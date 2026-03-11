// public/client.js

const socket = io();
const audioPlayer = document.getElementById('audio-player');
const songTitle = document.getElementById('song-title');
const statusMessage = document.getElementById('status-message');

// Ses kontrol elementleri
const volumeDisplay = document.getElementById('volume-display');

const channelsContainer = document.getElementById('channels-container'); // Yeni
const currentChannelNameSpan = document.getElementById('current-channel-name'); // Yeni
const channelStatusesDiv = document.getElementById('channel-statuses'); // Yeni

let currentChannelId = 'general'; // Varsayılan olarak ana kanal
let firstSongData = null; // İlk şarkı verilerini saklamak için
let allChannels = []; // Mevcut tüm kanalları saklamak için
let currentSongPosition = 0; // Şarkı pozisyonu
let currentSongDuration = 0; // Şarkı süresi
let isPlaying = false; // Çalma durumu

// Senkronizasyon için değişkenler
let serverTimeOffset = 0; // Sunucu ile istemci arasındaki zaman farkı
let lastServerTime = 0; // Son sunucu zamanı
let syncInterval = null; // Senkronizasyon timer'ı

// Admin mikrofon sesi için
let adminMicAudio = null;
let adminMicContext = null;
let adminMicGain = null;
let isAdminMicActive = false;

// DJ mikrofon sesi için
let djMicAudio = null;
let djMicContext = null;
let djMicGain = null;
let isDjMicActive = false;

// Performans için değişkenler
let lastUpdateTime = 0;
let updateThrottle = 100; // 100ms throttle

// DOMContentLoaded olayı ile sadece dinleme arayüzünü oluştur
document.addEventListener('DOMContentLoaded', () => {
    const playerContainer = document.querySelector('.current-song').parentNode; // audio-player'ın üst öğesi
    
    // Sadece dinleme durumu için container
    const statusContainer = document.createElement('div');
    statusContainer.id = 'listener-status';
    statusContainer.style.marginTop = '10px';
    statusContainer.style.textAlign = 'center';
    
    // Dinleme durumu mesajı
    const listenerStatus = document.createElement('div');
    listenerStatus.id = 'listener-status-message';
    listenerStatus.style.padding = '10px';
    listenerStatus.style.background = 'rgba(255, 255, 255, 0.1)';
    listenerStatus.style.borderRadius = '10px';
    listenerStatus.style.marginBottom = '10px';
    listenerStatus.textContent = 'Radyo yayını dinleniyor...';
    
    // Başlatma butonu (gerekirse)
    const startButton = document.createElement('button');
    startButton.id = 'start-radio-button';
    startButton.textContent = '🎵 Radyoyu Başlat';
    startButton.style.display = 'none';
    startButton.style.padding = '10px 20px';
    startButton.style.margin = '10px';
    startButton.style.border = 'none';
    startButton.style.borderRadius = '20px';
    startButton.style.background = 'linear-gradient(45deg, #4CAF50, #45a049)';
    startButton.style.color = 'white';
    startButton.style.cursor = 'pointer';
    startButton.style.fontSize = '14px';
    
    // Ses seviyesi kontrolü (dinleyiciler için)
    const volumeContainer = document.createElement('div');
    volumeContainer.style.marginTop = '10px';
    
    const volumeLabel = document.createElement('span');
    volumeLabel.textContent = 'Ses Seviyesi: ';
    volumeLabel.style.marginRight = '10px';
    
    const volumeControl = document.createElement('input');
    volumeControl.type = 'range';
    volumeControl.id = 'volume-control';
    volumeControl.min = '0';
    volumeControl.max = '100';
    volumeControl.value = '100';
    volumeControl.style.width = '150px';
    volumeControl.style.marginRight = '10px';
    
    // Progress bar (sadece gösterim için)
    const progressContainer = document.createElement('div');
    progressContainer.style.marginTop = '15px';
    progressContainer.style.width = '100%';
    
    const progressBar = document.createElement('input');
    progressBar.type = 'range';
    progressBar.id = 'progress-bar';
    progressBar.min = '0';
    progressBar.max = '100';
    progressBar.value = '0';
    progressBar.style.width = '100%';
    progressBar.disabled = true; // Dinleyiciler için sadece gösterim
    
    const timeDisplay = document.createElement('div');
    timeDisplay.id = 'time-display';
    timeDisplay.style.fontSize = '12px';
    timeDisplay.style.marginTop = '5px';
    timeDisplay.textContent = '00:00 / 00:00';
    
    // Elementleri container'a ekle
    statusContainer.appendChild(listenerStatus);
    statusContainer.appendChild(startButton);
    volumeContainer.appendChild(volumeLabel);
    volumeContainer.appendChild(volumeControl);
    progressContainer.appendChild(progressBar);
    progressContainer.appendChild(timeDisplay);
    
    // Container'ları sayfaya ekle
    playerContainer.insertBefore(statusContainer, statusMessage);
    playerContainer.insertBefore(volumeContainer, statusMessage);
    playerContainer.insertBefore(progressContainer, statusMessage);
    
    // Başlatma butonu event listener'ı
    startButton.addEventListener('click', () => {
        if (audioPlayer.src) {
            audioPlayer.play()
                .then(() => {
                    startButton.style.display = 'none';
                    const listenerStatus = document.getElementById('listener-status-message');
                    if (listenerStatus) {
                        listenerStatus.textContent = '🎵 Şu an çalıyor...';
                        listenerStatus.style.color = '#4CAF50';
                    }
                })
                .catch(error => {
                    console.error('Manuel başlatma hatası:', error);
                });
        }
    });
    
    // Ses seviyesi kontrolü
    volumeControl.addEventListener('input', (e) => {
        audioPlayer.volume = e.target.value / 100;
        volumeDisplay.textContent = `Ses: ${e.target.value}%`;
    });
    
    // Başlangıçta sokete ana kanala katıl komutunu gönder
    socket.emit('join_channel', currentChannelId);
    
    // Periyodik güncelleme artık senkronizasyon timer'ı ile yapılıyor
});

// Sunucu zamanını senkronize et
function syncServerTime(serverTime) {
    const clientTime = Date.now();
    serverTimeOffset = serverTime - clientTime;
    lastServerTime = serverTime;
    console.log(`Senkronizasyon: Sunucu zamanı ${serverTime}, Offset ${serverTimeOffset}ms`);
}

// Senkronize şarkı pozisyonu hesapla
function getSyncedPosition(songStartTime, serverTime) {
    if (!songStartTime || !serverTime) return 0;
    
    const currentTime = Date.now() + serverTimeOffset;
    const elapsed = currentTime - songStartTime;
    const position = Math.floor(elapsed / 1000);
    
    return Math.max(0, Math.min(position, currentSongDuration));
}

// Zaman gösterimini güncelle (senkronize)
function updateTimeDisplay() {
    const timeDisplay = document.getElementById('time-display');
    if (timeDisplay) {
        const currentMinutes = Math.floor(currentSongPosition / 60);
        const currentSeconds = currentSongPosition % 60;
        const totalMinutes = Math.floor(currentSongDuration / 60);
        const totalSeconds = currentSongDuration % 60;
        
        timeDisplay.textContent = 
            `${String(currentMinutes).padStart(2, '0')}:${String(currentSeconds).padStart(2, '0')} / ` +
            `${String(totalMinutes).padStart(2, '0')}:${String(totalSeconds).padStart(2, '0')}`;
    }
}

// Progress bar'ı güncelle (throttled)
function updateProgressBar() {
    const now = Date.now();
    if (now - lastUpdateTime < updateThrottle) return;
    lastUpdateTime = now;
    
    const progressBar = document.getElementById('progress-bar');
    if (progressBar && currentSongDuration > 0) {
        const progress = (currentSongPosition / currentSongDuration) * 100;
        progressBar.value = progress;
    }
}

// Sunucudan 'play_song' olayı geldiğinde (senkronize)
socket.on('play_song', (data) => {
    console.log('Play song olayı alındı:', data);
    if (data.channelId === currentChannelId) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncServerTime(data.serverTime);
        }
        
        songTitle.textContent = data.songName;
        audioPlayer.src = data.songUrl;
        
        // Senkronize pozisyon hesapla
        const syncedPosition = getSyncedPosition(data.songStartTime, data.serverTime);
        audioPlayer.currentTime = syncedPosition;
        
        // Audio player ayarlarını kontrol et
        audioPlayer.volume = 1.0; // Ses seviyesini maksimuma çıkar
        audioPlayer.muted = false; // Sessizi kapat
        
        console.log('Audio player ayarları:', {
            src: audioPlayer.src,
            volume: audioPlayer.volume,
            muted: audioPlayer.muted,
            syncedPosition: syncedPosition
        });

        // Pozisyon ve süre bilgilerini güncelle (gerçek süre)
        currentSongPosition = syncedPosition;
        currentSongDuration = data.estimatedDuration || 0;
        isPlaying = true;
        
        updateTimeDisplay();
        updateProgressBar();

        // Periyodik senkronizasyon timer'ını başlat
        if (syncInterval) {
            clearInterval(syncInterval);
        }
        syncInterval = setInterval(() => {
            if (isPlaying && data.songStartTime) {
                currentSongPosition = getSyncedPosition(data.songStartTime, data.serverTime);
                updateTimeDisplay();
                updateProgressBar();
                
                // Şarkı bittiyse sunucuya bildir
                if (currentSongPosition >= currentSongDuration - 1) {
                    console.log('Şarkı bitti, sunucuya bildiriliyor...');
                    socket.emit('song_ended', currentChannelId);
                    clearInterval(syncInterval);
                    syncInterval = null;
                }
            }
        }, 1000);

        // Şarkı yüklendiğinde çal
        audioPlayer.addEventListener('loadeddata', function playSong() {
            audioPlayer.removeEventListener('loadeddata', playSong);
            console.log('Şarkı yüklendi, çalmaya başlıyor...');
            console.log('Audio player durumu:', {
                src: audioPlayer.src,
                volume: audioPlayer.volume,
                muted: audioPlayer.muted,
                paused: audioPlayer.paused,
                readyState: audioPlayer.readyState,
                syncedPosition: syncedPosition
            });
            
            // Ses seviyesini tekrar kontrol et
            audioPlayer.volume = 1.0;
            audioPlayer.muted = false;
            
            audioPlayer.play()
                .then(() => {
                    console.log('Şarkı başarıyla çalıyor');
                    statusMessage.textContent = 'Şu an çalıyor...';
                    const listenerStatus = document.getElementById('listener-status-message');
                    const startButton = document.getElementById('start-radio-button');
                    if (listenerStatus) {
                        listenerStatus.textContent = '🎵 Şu an çalıyor...';
                        listenerStatus.style.color = '#4CAF50';
                    }
                    if (startButton) {
                        startButton.style.display = 'none';
                    }
                })
                .catch(error => {
                    console.error('Şarkı çalma hatası:', error);
                    statusMessage.textContent = 'Şarkı çalmaya başlayamadı. Lütfen "Radyoyu Başlat" butonuna tıklayın.';
                    const listenerStatus = document.getElementById('listener-status-message');
                    const startButton = document.getElementById('start-radio-button');
                    if (listenerStatus) {
                        listenerStatus.textContent = '⏸️ Radyo hazır, başlatmak için tıklayın';
                        listenerStatus.style.color = '#ff9800';
                    }
                    if (startButton) {
                        startButton.style.display = 'inline-block';
                    }
                });
        });

        // Hata durumunda
        audioPlayer.addEventListener('error', (e) => {
            console.error('Audio yükleme hatası:', e);
            statusMessage.textContent = 'Şarkı yüklenirken hata oluştu.';
        });
    }
});

// Şarkı duraklatıldığında (senkronize)
socket.on('channel_paused', (data) => {
    if (data.channelId === currentChannelId) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncServerTime(data.serverTime);
        }
        
        isPlaying = false;
        audioPlayer.pause(); // Ses çalmayı durdur
        
        // Senkronizasyon timer'ını durdur
        if (syncInterval) {
            clearInterval(syncInterval);
            syncInterval = null;
        }
        
        const listenerStatus = document.getElementById('listener-status-message');
        if (listenerStatus) {
            listenerStatus.textContent = '⏸️ Radyo duraklatıldı';
            listenerStatus.style.color = '#ff9800';
        }
        statusMessage.textContent = 'Şarkı duraklatıldı.';
    }
});

// Şarkı devam ettirildiğinde (senkronize)
socket.on('channel_resumed', (data) => {
    if (data.channelId === currentChannelId) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncServerTime(data.serverTime);
        }
        
        isPlaying = true;
        audioPlayer.play(); // Ses çalmayı devam ettir
        
        // Senkronizasyon timer'ını yeniden başlat
        if (syncInterval) {
            clearInterval(syncInterval);
        }
        // Timer'ı yeniden başlatmak için play_song event'ini bekleyeceğiz
        
        const listenerStatus = document.getElementById('listener-status-message');
        if (listenerStatus) {
            listenerStatus.textContent = '🎵 Şu an çalıyor...';
            listenerStatus.style.color = '#4CAF50';
        }
        statusMessage.textContent = 'Şarkı devam ediyor...';
    }
});

// Şarkıda sarma yapıldığında
socket.on('channel_seeked', (data) => {
    if (data.channelId === currentChannelId) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncServerTime(data.serverTime);
        }
        
        currentSongPosition = data.currentPosition;
        updateTimeDisplay();
        updateProgressBar();
        
        if (audioPlayer.readyState >= 2) { // HAVE_CURRENT_DATA
            audioPlayer.currentTime = data.seekToSeconds;
        }
        
        // Senkronizasyon timer'ını yeniden başlat
        if (syncInterval) {
            clearInterval(syncInterval);
        }
        // Timer'ı yeniden başlatmak için play_song event'ini bekleyeceğiz
    }
});

// Sunucudan genel radyo durumu güncellemesi geldiğinde (tüm kanalların durumu)
socket.on('radio_status_update', (statuses) => {
    channelStatusesDiv.innerHTML = ''; // Önceki durumları temizle
    for (const channelId in statuses) {
        const status = statuses[channelId];
        const p = document.createElement('p');
        p.innerHTML = `<strong>${channelId === 'general' ? 'Ana Kanal' : `${channelId}'ın Kanalı`}:</strong> ${status.isPlaying ? status.currentSong : 'Kapalı / Boş'} (Dinleyici: ${status.listeners})`;
        channelStatusesDiv.appendChild(p);
    }

    // Aktif kanalın durumunu güncelle (eğer aktif kanal boşaldıysa)
    if (statuses[currentChannelId] && !statuses[currentChannelId].isPlaying) {
        songTitle.textContent = 'Radyo Kapalı';
        statusMessage.textContent = statuses[currentChannelId].message || 'Aktif kanal yayını şu an yok.';
        audioPlayer.pause();
        audioPlayer.src = '';
        firstSongData = null;
    }
});

// Sunucudan 'radio_status' geldiğinde (bu artık daha çok kanal boşaldığında veya benzer özel durumlarda tetiklenir)
socket.on('radio_status', (data) => {
    // Sadece aktif kanalı ilgilendiren özel durum mesajlarını işle
    if (data.channelId === currentChannelId) {
        if (!data.isPlaying) {
            songTitle.textContent = 'Radyo Kapalı';
            statusMessage.textContent = data.message || 'Radyo yayını şu an yok.';
            audioPlayer.pause();
            audioPlayer.src = '';
            firstSongData = null;
        } else if (data.currentSong) {
            // Şarkı zaten çalmaya başladıysa butonu gizle
        }
    }
});


// Sunucudan mevcut kanallar geldiğinde
socket.on('available_channels', (channels) => {
    allChannels = channels; // Tüm kanalları sakla
    channelsContainer.innerHTML = ''; // Kanalları temizle
    const select = document.createElement('select');
    select.id = 'channel-selector';
    channels.forEach(channel => {
        const option = document.createElement('option');
        option.value = channel.id;
        option.textContent = channel.name;
        if (channel.id === currentChannelId) {
            option.selected = true;
        }
        select.appendChild(option);
    });

    select.addEventListener('change', (e) => {
        const newChannelId = e.target.value;
        currentChannelId = newChannelId;
        currentChannelNameSpan.textContent = allChannels.find(c => c.id === newChannelId).name;
        socket.emit('join_channel', newChannelId); // Yeni kanala katılma isteği gönder
        audioPlayer.pause(); // Kanal değiştirince mevcut şarkıyı durdur
        audioPlayer.src = '';
        songTitle.textContent = 'Yükleniyor...';
        statusMessage.textContent = 'Kanal değiştiriliyor...';
    });

    const label = document.createElement('label');
    label.htmlFor = 'channel-selector';
    label.textContent = 'Kanal Seç: ';
    channelsContainer.appendChild(label);
    channelsContainer.appendChild(select);

    currentChannelNameSpan.textContent = allChannels.find(c => c.id === currentChannelId).name;
});


// Şarkı bittiğinde sunucuya bildir
audioPlayer.addEventListener('ended', () => {
    console.log(`[${currentChannelId}] Şarkı bitti, sunucuya bildiriliyor...`);
    socket.emit('song_ended', currentChannelId); // Hangi kanalın şarkısının bittiğini bildir
    statusMessage.textContent = 'Sonraki şarkı yükleniyor...';
});

// Audio player event listener'ları
audioPlayer.addEventListener('volumechange', () => {
    console.log('Ses seviyesi değişti:', audioPlayer.volume);
    volumeDisplay.textContent = `Ses: ${Math.round(audioPlayer.volume * 100)}%`;
});

// Hata yönetimi
audioPlayer.addEventListener('error', (e) => {
    console.error('Audio hatası:', e);
    statusMessage.textContent = 'Şarkı yüklenirken veya çalarken bir hata oluştu.';
});

// Sayfa yüklendiğinde ve bağlantı kurulduğunda durum mesajı
socket.on('connect', () => {
    statusMessage.textContent = 'Sunucuya bağlandı.';
    
    // Yeniden bağlantı durumunu socket'e bildir
    if (window.wasConnected) {
        socket.auth = { isReconnecting: true };
        console.log('Yeniden bağlantı kuruldu');
    } else {
        window.wasConnected = true;
    }
    
    // Bağlandıktan sonra mevcut kanalları iste
    socket.emit('get_available_channels', (channels) => {
        // Kanallar zaten available_channels event'i ile gönderiliyor
        console.log('Mevcut kanallar alındı:', channels);
    });
    
    // Ana kanalın mevcut durumunu kontrol et ve şarkıyı başlat
    socket.emit('get_channel_status', { channelId: currentChannelId }, (status) => {
        if (status && status.isPlaying && status.currentSong) {
            console.log('Ana kanalda şarkı çalıyor, başlatılıyor:', status.currentSong);
            songTitle.textContent = status.currentSong;
            statusMessage.textContent = 'Şarkı yükleniyor...';
            
            // Şarkıyı yükle ve çal
            audioPlayer.src = `/muziklerim/${status.currentSong}`;
            audioPlayer.load();
            
            // Şarkı yüklendiğinde çal
            audioPlayer.addEventListener('loadeddata', function onLoadedData() {
                audioPlayer.removeEventListener('loadeddata', onLoadedData);
                audioPlayer.play()
                    .then(() => {
                        console.log('Ana kanal şarkısı başarıyla çalıyor');
                        statusMessage.textContent = 'Şu an çalıyor...';
                        isPlaying = true;
                    })
                    .catch(error => {
                        console.error('Ana kanal şarkısı çalma hatası:', error);
                        statusMessage.textContent = 'Şarkı çalmaya başlayamadı.';
                    });
            });
        } else {
            console.log('Ana kanalda şarkı çalmıyor');
            songTitle.textContent = 'Radyo Kapalı';
            statusMessage.textContent = 'Ana kanalda şarkı çalmıyor.';
        }
    });
});

socket.on('disconnect', () => {
    statusMessage.textContent = 'Sunucu bağlantısı kesildi.';
    
    // Timer'ları temizle
    if (syncInterval) {
        clearInterval(syncInterval);
        syncInterval = null;
    }
});

// Sayfa kapatılırken temizlik
window.addEventListener('beforeunload', () => {
    if (syncInterval) {
        clearInterval(syncInterval);
    }
});

// Admin mikrofon sesi alma
socket.on('admin_mic_audio', (audioData) => {
    if (!isAdminMicActive) {
        // İlk kez admin mikrofon sesi geldiğinde audio context oluştur
        adminMicContext = new (window.AudioContext || window.webkitAudioContext)();
        adminMicGain = adminMicContext.createGain();
        adminMicGain.gain.value = 0.5; // Varsayılan ses seviyesi
        adminMicGain.connect(adminMicContext.destination);
        isAdminMicActive = true;
    }
    
    // Audio data'yı decode et ve çal
    if (adminMicContext && adminMicContext.state === 'running') {
        adminMicContext.decodeAudioData(audioData, (buffer) => {
            const source = adminMicContext.createBufferSource();
            source.buffer = buffer;
            source.connect(adminMicGain);
            source.start(0);
        });
    }
});

// Admin mikrofon durumu
socket.on('admin_mic_status', (status) => {
    if (status.active) {
        console.log('Admin mikrofonu aktif');
        // Mikrofon aktif olduğunda şarkı sesini biraz kıs
        if (audioPlayer) {
            audioPlayer.volume = Math.max(0.3, audioPlayer.volume * 0.7);
        }
    } else {
        console.log('Admin mikrofonu kapalı');
        // Mikrofon kapandığında şarkı sesini geri yükselt
        if (audioPlayer) {
            audioPlayer.volume = Math.min(1.0, audioPlayer.volume * 1.4);
        }
    }
});

// DJ mikrofon sesi alma
socket.on('dj_mic_audio', (data) => {
    if (!isDjMicActive) {
        // İlk kez DJ mikrofon sesi geldiğinde audio context oluştur
        djMicContext = new (window.AudioContext || window.webkitAudioContext)();
        djMicGain = djMicContext.createGain();
        djMicGain.gain.value = 0.5; // Varsayılan ses seviyesi
        djMicGain.connect(djMicContext.destination);
        isDjMicActive = true;
    }
    
    // Audio data'yı decode et ve çal
    if (djMicContext && djMicContext.state === 'running') {
        djMicContext.decodeAudioData(data.audioData, (buffer) => {
            const source = djMicContext.createBufferSource();
            source.buffer = buffer;
            source.connect(djMicGain);
            source.start(0);
        });
    }
});

// DJ mikrofon durumu
socket.on('dj_mic_status', (status) => {
    if (status.active) {
        console.log('DJ mikrofonu aktif:', status.djUsername);
        // Mikrofon aktif olduğunda şarkı sesini biraz kıs
        if (audioPlayer) {
            audioPlayer.volume = Math.max(0.3, audioPlayer.volume * 0.7);
        }
    } else {
        console.log('DJ mikrofonu kapalı:', status.djUsername);
        // Mikrofon kapandığında şarkı sesini geri yükselt
        if (audioPlayer) {
            audioPlayer.volume = Math.min(1.0, audioPlayer.volume * 1.4);
        }
    }
});

// Ses efektleri dinleme
socket.on('sound_effect_played', (data) => {
    console.log('🎵 Ses efekti alındı:', data.effect);
    
    // Ses efekti çal
    playSoundEffect(data.effect);
});

// Ses efektleri çalma fonksiyonu
function playSoundEffect(effectName) {
    try {
        // Ses efekti dosyasını yükle ve çal
        const audio = new Audio(`/sounds/${effectName}.mp3`);
        audio.volume = 0.3; // %30 ses seviyesi
        audio.play().catch(error => {
            console.error('Ses efekti çalınamadı:', error);
        });
        
        console.log(`🎵 Ses efekti çalınıyor: ${effectName}`);
    } catch (error) {
        console.error('Ses efekti yüklenemedi:', error);
    }
}

// İlk yüklemede varsayılan kanal adı
currentChannelNameSpan.textContent = 'Yükleniyor...';

// Dinleyici arayüzünde playPauseButton'u tamamen gizle
const playPauseButton = document.getElementById('play-pause-button');
if (playPauseButton) {
    playPauseButton.style.display = 'none';
}

// Merkezi senkronizasyon için yeni event'ler
socket.on('play_song_sync', (data) => {
    console.log('🎵 Senkronize şarkı başlatma alındı:', data);
    if (data.channelId === currentChannelId) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncServerTime(data.serverTime);
        }
        
        songTitle.textContent = data.songName;
        
        // Eğer aynı şarkı çalıyorsa, audio player'ı değiştirme
        if (audioPlayer.src === data.songUrl && !audioPlayer.paused) {
            console.log('🎵 Aynı şarkı çalıyor, audio player değiştirilmiyor');
            return;
        }
        
        audioPlayer.src = data.songUrl;
        
        // Audio player ayarlarını kontrol et
        audioPlayer.volume = 1.0;
        audioPlayer.muted = false;
        
        // Başlangıç gecikmesini hesapla
        const now = Date.now();
        const timeUntilStart = data.songStartTime - now;
        
        console.log(`⏰ Şarkı ${timeUntilStart}ms sonra başlayacak`);
        
        // Şarkıyı yükle ve planlanan zamanda başlat
        audioPlayer.addEventListener('loadeddata', function onLoadedData() {
            audioPlayer.removeEventListener('loadeddata', onLoadedData);
            
            // Planlanan zamanda başlat
            setTimeout(() => {
                audioPlayer.play().then(() => {
                    console.log('✅ Şarkı senkronize olarak başlatıldı');
                    isPlaying = true;
                    currentSongPosition = 0;
                    currentSongDuration = data.estimatedDuration || 0;
                    
                    updateTimeDisplay();
                    updateProgressBar();
                    
                    statusMessage.textContent = 'Şu an çalıyor...';
                    const listenerStatus = document.getElementById('listener-status-message');
                    const startButton = document.getElementById('start-radio-button');
                    if (listenerStatus) {
                        listenerStatus.textContent = '🎵 Şu an çalıyor...';
                        listenerStatus.style.color = '#4CAF50';
                    }
                    if (startButton) {
                        startButton.style.display = 'none';
                    }
                }).catch(error => {
                    console.error('❌ Senkronize şarkı başlatma hatası:', error);
                });
            }, Math.max(0, timeUntilStart));
        });
        
        audioPlayer.load();
    }
});

// Server'dan gelen progress güncellemesi (SADECE PROGRESS BAR İÇİN)
socket.on('sync_progress', (data) => {
    if (data.channelId === currentChannelId) {
        // Sadece progress bar'ı güncelle, audio player'ı bozma
        currentSongPosition = data.currentPosition;
        currentSongDuration = data.totalDuration;
        
        updateTimeDisplay();
        updateProgressBar();
        
        // Audio player'ı sadece çok büyük fark varsa düzelt (5 saniyeden fazla)
        if (audioPlayer && !audioPlayer.paused) {
            const timeDiff = Math.abs(audioPlayer.currentTime - data.currentPosition);
            if (timeDiff > 5) {
                console.log(`🔄 Audio player pozisyonu düzeltiliyor: ${audioPlayer.currentTime}s -> ${data.currentPosition}s`);
                audioPlayer.currentTime = data.currentPosition;
            }
        }
    }
});