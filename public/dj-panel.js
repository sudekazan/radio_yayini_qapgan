// DJ paneli için JavaScript

const storedUsername = localStorage.getItem('djUsername');
const socket = io({
    auth: storedUsername ? { djUsername: storedUsername } : {}
});

let currentDjUsername = '';
let isLoggedIn = false;
let currentDjPosition = 0;
let currentDjDuration = 0;
let isDjPlaying = false;

// Global değişkenler - arama için
let allAvailableSongsDj = [];
let currentDjPlaylistData = [];

// DJ için ses çalma özelliği
let djAudioPlayer = null;
let djIsListening = false;
let djCurrentChannel = 'own';
let djCurrentPosition = 0;
let djTotalDuration = 0;
let djIsPlaying = false;

// Stream tabanlı audio player sistemi
let djStreamPlayer = null;
let isDjStreamMode = false;

// Stream modunu kontrol et
async function checkDjStreamAvailability() {
    return new Promise((resolve) => {
        const testStream = new Audio();
        testStream.src = `http://localhost:8000/${currentDjUsername}`;
        testStream.addEventListener('canplay', () => {
            isDjStreamMode = true;
            resolve(true);
        });
        testStream.addEventListener('error', () => {
            isDjStreamMode = false;
            resolve(false);
        });
        testStream.load();
    });
}

// Hibrit DJ audio player setup
async function setupHybridDjAudioPlayer() {
    const streamAvailable = await checkDjStreamAvailability();
    
    if (streamAvailable) {
        console.log('🎵 DJ Stream modu aktif');
        djStreamPlayer = new Audio();
        djStreamPlayer.src = `http://localhost:8000/${currentDjUsername}`;
        djStreamPlayer.volume = 1.0;
        
        // Stream event listeners
        djStreamPlayer.addEventListener('canplay', () => {
            djIsPlaying = true;
            isDjPlaying = true;
            updateDjStreamStatus('Çalıyor');
        });
        
        djStreamPlayer.addEventListener('error', () => {
            console.log('❌ DJ Stream hatası, dosya moduna geçiliyor');
            isDjStreamMode = false;
            setupFileBasedDjAudioPlayer();
        });
        
        djStreamPlayer.load();
        djStreamPlayer.play().catch(error => {
            console.error('❌ DJ Stream başlatma hatası:', error);
            isDjStreamMode = false;
            setupFileBasedDjAudioPlayer();
        });
    } else {
        console.log('📁 DJ Dosya modu aktif');
        setupFileBasedDjAudioPlayer();
    }
}

// Dosya tabanlı DJ audio player (mevcut sistem)
function setupFileBasedDjAudioPlayer() {
    djAudioPlayer = new Audio();
    djAudioPlayer.volume = 1.0;
    // ... existing file-based logic ...
}

// DJ Stream durumu güncelleme----------------------------------------------------------
function updateDjStreamStatus(status) {
    const statusDot = document.getElementById('dj-status-indicator')?.querySelector('.status-dot');
    const statusText = document.getElementById('dj-status-indicator')?.querySelector('.status-text');
    
    if (statusDot) {
        statusDot.className = `status-dot ${status === 'Çalıyor' ? 'playing' : ''}`;
    }
    if (statusText) {
        statusText.textContent = `${status} ${isDjStreamMode ? '(Stream)' : '(Dosya)'}`;
    }
}

// Senkronizasyon için değişkenler
let serverTimeOffset = 0;
let lastServerTime = 0;
let djSyncInterval = null;

// DJ Mikrofon kontrolü için değişkenler
let djMicStream = null;
let djMicAudioContext = null;
let djMicGainNode = null;
let isDjMicActive = false;
let djOriginalMusicVolume = 1.0;
let djTalkMusicVolume = 0.3; // Konuşma sırasında şarkı sesi (varsayılan %30)

// Ses Efektleri Sistemi
let soundEffects = {
    'applause': { name: 'Alkış', file: '/sounds/applause.mp3' },
    'drumroll': { name: 'Drum Roll', file: '/sounds/drumroll.mp3' },
    'bell': { name: 'Zil', file: '/sounds/bell.mp3' },
    'whistle': { name: 'Düdük', file: '/sounds/whistle.mp3' },
    'airhorn': { name: 'Korna', file: '/sounds/airhorn.mp3' }
};

let audioContext = null;
let soundBuffers = {};

// DOM elementleri
const djPanelContainer = document.getElementById('dj-panel-container');
const djPanelTitle = document.getElementById('dj-panel-title');
const djCurrentSong = document.getElementById('dj-current-song');
const skipDjButton = document.getElementById('skip-dj-button');
const availableSongsListDj = document.getElementById('available-songs-list-dj');
const currentDjPlaylistList = document.getElementById('current-dj-playlist-list');
const clearDjPlaylistButton = document.getElementById('clear-dj-playlist-button');
const saveDjPlaylistButton = document.getElementById('save-dj-playlist-button');
const djLogoutButton = document.getElementById('dj-logout-button');

// Şarkı kontrol elementleri
const playPauseDjButton = document.getElementById('play-pause-dj');
const djProgressBar = document.getElementById('dj-progress');
const djTimeDisplay = document.getElementById('dj-time-display');

// DJ giriş kontrolü
function checkDjLogin() {
    if (storedUsername) {
        currentDjUsername = storedUsername;
        isLoggedIn = true;
        djPanelContainer.style.display = 'block';
        djPanelTitle.textContent = `${currentDjUsername} - DJ Paneli`;
        loadDjData();
        setupDjSongControls();
        setupDjAudioControls();
        
        // Arama fonksiyonunu biraz gecikmeli olarak ayarla
        setTimeout(() => {
            setupDjSearchFunctionality();
        }, 1000);
    } else {
        window.location.href = '/dj-login';
    }
}

// DJ şarkı kontrol butonlarını ayarla
function setupDjSongControls() {
    // Play/Pause butonu - sadece kanal durumunu değiştirir, ses çalmaz
    playPauseDjButton.addEventListener('click', () => {
        console.log('Play/Pause butonuna tıklandı. isDjPlaying:', isDjPlaying);
        
        // Buton tıklama sıklığını kontrol et
        if (playPauseDjButton.disabled) {
            console.log('Buton devre dışı, işlem bekleniyor...');
            return;
        }
        
        // Butonu geçici olarak devre dışı bırak
        playPauseDjButton.disabled = true;
        
        if (isDjPlaying) {
            console.log('pause_channel emit gönderiliyor:', currentDjUsername);
            socket.emit('pause_channel', currentDjUsername);
        } else {
            console.log('resume_channel emit gönderiliyor:', currentDjUsername);
            socket.emit('resume_channel', currentDjUsername);
        }
        
        // 1 saniye sonra butonu tekrar aktif et
        setTimeout(() => {
            playPauseDjButton.disabled = false;
        }, 1000);
    });
    
    // Progress bar kontrolü
    djProgressBar.addEventListener('input', (e) => {
        const seekPercentage = e.target.value / 100;
        const seekSeconds = Math.floor(seekPercentage * currentDjDuration);
        socket.emit('seek_channel', { channelId: currentDjUsername, seekToSeconds: seekSeconds });
    });
    
    // Periyodik güncelleme kaldırıldı - audio player'ın timeupdate event'i kullanılıyor
}

// DJ ses çalma kontrollerini ayarla
function setupDjAudioControls() {
    const volumeSlider = document.getElementById('dj-volume-slider');
    const volumeDisplay = document.getElementById('dj-volume-display');
    const channelSelect = document.getElementById('dj-channel-select');
    const progressBar = document.getElementById('dj-progress-bar');
    const currentTimeSpan = document.getElementById('dj-current-time');
    const totalTimeSpan = document.getElementById('dj-total-time');
    const statusIndicator = document.getElementById('dj-status-indicator');
    const statusDot = statusIndicator.querySelector('.status-dot');
    const statusText = statusIndicator.querySelector('.status-text');
    
    // Audio player oluştur
    djAudioPlayer = new Audio();
    djAudioPlayer.volume = 1.0;
    
    // Ses seviyesi kontrolü
    volumeSlider.addEventListener('input', (e) => {
        const volume = e.target.value / 100;
        djAudioPlayer.volume = volume;
        volumeDisplay.textContent = `${e.target.value}%`;
    });
    
    // DJ paneli sadece kendi kanalını dinler
    djCurrentChannel = 'own';
    
    // Progress bar sadece görüntüleme için (kontrol yok)
    progressBar.disabled = true;
    
    // Audio player event listeners
    djAudioPlayer.addEventListener('timeupdate', () => {
        if (!djAudioPlayer.paused) {
            djCurrentPosition = djAudioPlayer.currentTime;
            updateDjTimeDisplay();
            updateDjProgressBar();
            
            // Sol panel kontrollerini de güncelle
            currentDjPosition = djCurrentPosition;
            updateDjTimeDisplay();
            updateDjProgressBar();
        }
    });
    
    djAudioPlayer.addEventListener('ended', () => {
        djIsPlaying = false;
        statusDot.className = 'status-dot';
        statusText.textContent = 'Şarkı bitti';
    });
    
    // Başlangıç durumu
    statusDot.className = 'status-dot connected';
    statusText.textContent = 'Hazır';
    
    // Başlangıçta DJ'in kendi kanalını göster
    document.getElementById('dj-current-channel').textContent = 'Kendi Yayınım';
    
    // Panel açıldığında DJ'in kendi kanalının durumunu çek
    socket.emit('get_channel_status', { channelId: currentDjUsername });
    
    function updateDjTimeDisplay() {
        const currentMinutes = Math.floor(djCurrentPosition / 60);
        const currentSeconds = Math.floor(djCurrentPosition % 60);
        const totalMinutes = Math.floor(djTotalDuration / 60);
        const totalSeconds = Math.floor(djTotalDuration % 60);
        
        currentTimeSpan.textContent = 
            `${String(currentMinutes).padStart(2, '0')}:${String(currentSeconds).padStart(2, '0')}`;
        totalTimeSpan.textContent = 
            `${String(totalMinutes).padStart(2, '0')}:${String(totalSeconds).padStart(2, '0')}`;
    }
    
    function updateDjProgressBar() {
        if (djTotalDuration > 0) {
            const progress = (djCurrentPosition / djTotalDuration) * 100;
            progressBar.value = progress;
        }
    }
}

// Sunucu zamanını senkronize et (DJ)
function syncDjServerTime(serverTime) {
    const clientTime = Date.now();
    serverTimeOffset = serverTime - clientTime;
    lastServerTime = serverTime;
    console.log(`DJ Senkronizasyon: Sunucu zamanı ${serverTime}, Offset ${serverTimeOffset}ms`);
}

// Senkronize şarkı pozisyonu hesapla (DJ)
function getDjSyncedPosition(songStartTime, serverTime) {
    if (!songStartTime || !serverTime) return 0;
    
    const currentTime = Date.now() + serverTimeOffset;
    const elapsed = currentTime - songStartTime;
    const position = Math.floor(elapsed / 1000);
    
    return Math.max(0, Math.min(position, currentDjDuration));
}

// DJ zaman gösterimini güncelle (senkronize)
function updateDjTimeDisplay() {
    const currentMinutes = Math.floor(currentDjPosition / 60);
    const currentSeconds = currentDjPosition % 60;
    const totalMinutes = Math.floor(currentDjDuration / 60);
    const totalSeconds = currentDjDuration % 60;
    
    djTimeDisplay.textContent = 
        `${String(currentMinutes).padStart(2, '0')}:${String(currentSeconds).padStart(2, '0')} / ` +
        `${String(totalMinutes).padStart(2, '0')}:${String(totalSeconds).padStart(2, '0')}`;
}

// DJ progress bar'ını güncelle (senkronize)
function updateDjProgressBar() {
    if (currentDjDuration > 0) {
        const progress = (currentDjPosition / currentDjDuration) * 100;
        djProgressBar.value = progress;
    }
}

// DJ verilerini yükle
function loadDjData() {
    console.log('📊 DJ verileri yükleniyor...');
    try {
        // Mevcut şarkıları yükle
        socket.emit('get_available_songs', (songs) => {
            console.log('📡 DJ için şarkılar alındı:', songs);
            if (songs && Array.isArray(songs)) {
                // Global değişkeni güncelle
                allAvailableSongsDj = songs;
                console.log('✅ DJ global şarkı listesi güncellendi:', allAvailableSongsDj);
                updateAvailableSongsDj(songs);
            } else {
                console.error('❌ Şarkı listesi alınamadı');
                allAvailableSongsDj = [];
                updateAvailableSongsDj([]);
            }
        });
        
        // DJ'in kendi kanal durumunu yükle
        socket.emit('get_dj_radio_status', currentDjUsername, (status) => {
            console.log('📡 DJ radyo durumu alındı:', status);
            if (status) {
                // Global çalma listesi değişkenini güncelle
                if (status.playlist) {
                    currentDjPlaylistData = status.playlist;
                    console.log('✅ DJ global çalma listesi güncellendi:', currentDjPlaylistData);
                }
                updateDjRadioStatus(status);
            } else {
                console.error('❌ DJ radyo durumu alınamadı');
                currentDjPlaylistData = [];
                updateDjRadioStatus({ isPlaying: false, currentSong: null, playlist: [] });
            }
        });
        
        // Sağ panel için DJ'in kendi kanalının durumunu çek
        socket.emit('get_channel_status', { channelId: currentDjUsername });
        console.log('✅ DJ verileri yükleme tamamlandı');
    } catch (error) {
        console.error('❌ DJ verileri yüklenirken hata:', error);
    }
}

// Mevcut şarkıları güncelle (DJ paneli için)
function updateAvailableSongsDj(songs, searchTerm = '') {
    console.log('🎨 DJ şarkıları render ediliyor, searchTerm:', searchTerm);
    console.log('📊 Şarkılar:', songs);
    console.log('🔍 availableSongsListDj elementi:', availableSongsListDj);
    console.log('📋 Global allAvailableSongsDj:', allAvailableSongsDj);
    
    if (!availableSongsListDj) {
        console.error('❌ availableSongsListDj elementi bulunamadı');
        return;
    }
    
    // Global değişkeni güncelle
    if (songs && songs.length > 0) {
        allAvailableSongsDj = songs;
        console.log('✅ Global şarkı listesi güncellendi:', allAvailableSongsDj);
    }
    
    availableSongsListDj.innerHTML = '';
    
    // Eğer songs parametresi yoksa, global değişkenden kullan
    const songsToUse = songs || allAvailableSongsDj;
    
    console.log('🔍 Kullanılacak şarkılar:', songsToUse);
    console.log('🔍 Arama terimi:', searchTerm);
    
    if (!songsToUse || songsToUse.length === 0) {
        console.log('📭 Şarkı listesi boş, yeniden yükleniyor...');
        availableSongsListDj.innerHTML = '<li>Şarkılar yükleniyor...</li>';
        // Şarkıları yeniden yükle
        loadDjData();
        return;
    }
    
    console.log('🎵 DJ şarkıları render ediliyor, toplam:', songsToUse.length);
    console.log('📋 Tüm şarkılar:', songsToUse);
    
    const filteredSongs = searchTerm 
        ? songsToUse.filter(song => {
            const songLower = song.toLowerCase();
            const searchLower = searchTerm.toLowerCase();
            const includes = songLower.includes(searchLower);
            console.log(`🔍 "${song}" içinde "${searchTerm}" aranıyor: ${includes}`);
            return includes;
        })
        : songsToUse;
        
    console.log('✅ Filtrelenmiş şarkılar:', filteredSongs);
    
    if (filteredSongs.length === 0) {
        console.log('🔍 Arama sonucu bulunamadı');
        availableSongsListDj.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
        return;
    }
    
    console.log('🔨 DJ şarkıları DOM elementleri oluşturuluyor...');
    filteredSongs.forEach((song, index) => {
        console.log(`🔨 DJ şarkı ${index + 1} oluşturuluyor:`, song);
        const li = document.createElement('li');
        li.draggable = true;
        li.dataset.song = song;
        li.innerHTML = `
            ${song}
            <button onclick="addToDjPlaylist('${song}')" style="margin-left: 10px;">Listeme Ekle</button>
        `;
        availableSongsListDj.appendChild(li);
        console.log(`✅ DJ şarkı ${index + 1} DOM'a eklendi:`, song);
    });
    
    console.log('✅ DJ şarkıları başarıyla render edildi');
    console.log('📊 Son DJ DOM durumu:', availableSongsListDj.innerHTML);
}

// Yeni arama fonksiyonları
function filterAvailableSongsDj(searchTerm) {
    console.log('🔍 DJ şarkıları filtreleniyor, arama terimi:', searchTerm);
    console.log('📋 Global allAvailableSongsDj:', allAvailableSongsDj);
    
    if (!availableSongsListDj) {
        console.error('❌ availableSongsListDj elementi bulunamadı');
        return;
    }
    
    if (!allAvailableSongsDj || allAvailableSongsDj.length === 0) {
        console.log('⚠️ Global şarkı listesi boş');
        availableSongsListDj.innerHTML = '<li>Şarkılar yükleniyor...</li>';
        return;
    }
    
    availableSongsListDj.innerHTML = '';
    
    console.log('🎵 DJ şarkıları filtreleniyor, toplam:', allAvailableSongsDj.length);
    console.log('📋 Tüm şarkılar:', allAvailableSongsDj);
    
    const filteredSongs = searchTerm 
        ? allAvailableSongsDj.filter(song => {
            const songLower = song.toLowerCase();
            const searchLower = searchTerm.toLowerCase();
            const includes = songLower.includes(searchLower);
            console.log(`🔍 "${song}" içinde "${searchTerm}" aranıyor: ${includes}`);
            return includes;
        })
        : allAvailableSongsDj;
        
    console.log('✅ Filtrelenmiş şarkılar:', filteredSongs);
    
    if (filteredSongs.length === 0) {
        console.log('🔍 Arama sonucu bulunamadı');
        availableSongsListDj.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
        return;
    }
    
    console.log('🔨 DJ şarkıları DOM elementleri oluşturuluyor...');
    filteredSongs.forEach((song, index) => {
        console.log(`🔨 DJ şarkı ${index + 1} oluşturuluyor:`, song);
        const li = document.createElement('li');
        li.draggable = true;
        li.dataset.song = song;
        li.innerHTML = `
            ${song}
            <button onclick="addToDjPlaylist('${song}')" style="margin-left: 10px;">Listeme Ekle</button>
        `;
        availableSongsListDj.appendChild(li);
        console.log(`✅ DJ şarkı ${index + 1} DOM'a eklendi:`, song);
    });
    
    console.log('✅ DJ şarkıları başarıyla filtrelendi');
    console.log('📊 Son DJ DOM durumu:', availableSongsListDj.innerHTML);
}

function filterDjPlaylist(searchTerm) {
    console.log('🔍 DJ çalma listesi filtreleniyor, arama terimi:', searchTerm);
    console.log('📋 Global currentDjPlaylistData:', currentDjPlaylistData);
    
    if (!currentDjPlaylistList) {
        console.error('❌ currentDjPlaylistList elementi bulunamadı');
        return;
    }
    
    if (!currentDjPlaylistData || currentDjPlaylistData.length === 0) {
        console.log('⚠️ Global çalma listesi boş');
        currentDjPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
        return;
    }
    
    currentDjPlaylistList.innerHTML = '';
    
    console.log('🎵 DJ çalma listesi filtreleniyor, toplam:', currentDjPlaylistData.length);
    console.log('📋 Tüm çalma listesi:', currentDjPlaylistData);
    
    const filteredPlaylist = searchTerm 
        ? currentDjPlaylistData.filter(song => {
            const songLower = song.toLowerCase();
            const searchLower = searchTerm.toLowerCase();
            const includes = songLower.includes(searchLower);
            console.log(`🔍 "${song}" içinde "${searchTerm}" aranıyor: ${includes}`);
            return includes;
        })
        : currentDjPlaylistData;
        
    console.log('✅ Filtrelenmiş çalma listesi:', filteredPlaylist);
    
    if (filteredPlaylist.length === 0) {
        console.log('🔍 Arama sonucu bulunamadı');
        currentDjPlaylistList.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
        return;
    }
    
    console.log('🔨 DJ çalma listesi DOM elementleri oluşturuluyor...');
    filteredPlaylist.forEach((song, index) => {
        console.log(`🔨 DJ çalma listesi şarkı ${index + 1} oluşturuluyor:`, song);
        const li = document.createElement('li');
        li.draggable = true;
        li.dataset.song = song;
        li.innerHTML = `${song} <button onclick="removeFromDjPlaylist(this)" style="margin-left: 10px; color: red;">❌</button>`;
        currentDjPlaylistList.appendChild(li);
        console.log(`✅ DJ çalma listesi şarkı ${index + 1} DOM'a eklendi:`, song);
    });
    
    console.log('✅ DJ çalma listesi başarıyla filtrelendi');
    console.log('📊 Son DJ çalma listesi DOM durumu:', currentDjPlaylistList.innerHTML);
}

// DJ'in radyo durumunu güncelle
function updateDjRadioStatus(status) {
    console.log('📻 DJ radyo durumu güncelleniyor:', status);
    
    if (status.isPlaying) {
        djCurrentSong.textContent = status.currentSong;
        isDjPlaying = true;
        playPauseDjButton.textContent = '⏸️ Duraklat';
    } else {
        djCurrentSong.textContent = 'Çalma listesi boş';
        isDjPlaying = false;
        playPauseDjButton.textContent = '▶️ Çal';
    }
    
    // Global çalma listesi değişkenini güncelle
    if (status.playlist) {
        currentDjPlaylistData = status.playlist;
        console.log('✅ DJ global çalma listesi güncellendi:', currentDjPlaylistData);
    }
    
    // Çalma listesini güncelle
    updateDjPlaylist(status.playlist || []);
}

// DJ'in çalma listesini güncelle
function updateDjPlaylist(playlist, searchTerm = '') {
    console.log('📋 DJ çalma listesi render ediliyor, searchTerm:', searchTerm);
    console.log('📊 Çalma listesi:', playlist);
    console.log('🔍 currentDjPlaylistList elementi:', currentDjPlaylistList);
    
    if (!currentDjPlaylistList) {
        console.error('❌ currentDjPlaylistList elementi bulunamadı');
        return;
    }
    
    // Global değişkeni güncelle
    if (playlist && playlist.length > 0) {
        currentDjPlaylistData = playlist;
        console.log('✅ Global çalma listesi güncellendi:', currentDjPlaylistData);
    }
    
    currentDjPlaylistList.innerHTML = '';
    
    // Eğer playlist parametresi yoksa, global değişkenden kullan
    const playlistToUse = playlist || currentDjPlaylistData;
    
    if (!playlistToUse || playlistToUse.length === 0) {
        console.log('📭 DJ çalma listesi boş');
        currentDjPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    } else {
        console.log('✅ DJ çalma listesi render ediliyor, toplam:', playlistToUse.length);
        const filteredPlaylist = searchTerm 
            ? playlistToUse.filter(song => song.toLowerCase().includes(searchTerm.toLowerCase()))
            : playlistToUse;
            
        console.log('🔍 Filtrelenmiş DJ çalma listesi:', filteredPlaylist);
        
        if (filteredPlaylist.length === 0) {
            console.log('🔍 DJ arama sonucu bulunamadı');
            currentDjPlaylistList.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
            return;
        }
        
        console.log('🔨 DJ çalma listesi DOM elementleri oluşturuluyor...');
        filteredPlaylist.forEach((song, index) => {
            console.log(`🔨 DJ çalma listesi şarkı ${index + 1} oluşturuluyor:`, song);
            const li = document.createElement('li');
            li.draggable = true;
            li.dataset.song = song;
            li.innerHTML = `${song} <button onclick="removeFromDjPlaylist(this)" style="margin-left: 10px; color: red;">❌</button>`;
            currentDjPlaylistList.appendChild(li);
            console.log(`✅ DJ çalma listesi şarkı ${index + 1} DOM'a eklendi:`, song);
        });
        
        // Sürükle-bırak özelliğini etkinleştir
        setupDjDragAndDrop();
        console.log('✅ DJ çalma listesi başarıyla render edildi');
    }
    
    // Güncelleme butonunu gizle
    saveDjPlaylistButton.style.display = 'none';
}

// DJ'in çalma listesine şarkı ekleme
function addToDjPlaylist(songName) {
    console.log('➕ DJ çalma listesine şarkı ekleniyor:', songName);
    
    const currentList = Array.from(currentDjPlaylistList.children).map(li => li.textContent.replace(' ❌', ''));
    if (!currentList.includes(songName)) {
        const li = document.createElement('li');
        li.innerHTML = `${songName} <button onclick="removeFromDjPlaylist(this)" style="margin-left: 10px; color: red;">❌</button>`;
        currentDjPlaylistList.appendChild(li);
        saveDjPlaylistButton.style.display = 'inline';
        
        // Global değişkeni güncelle
        currentDjPlaylistData.push(songName);
        console.log('✅ DJ global çalma listesi güncellendi:', currentDjPlaylistData);
    } else {
        console.log('⚠️ Şarkı zaten çalma listesinde:', songName);
    }
}

// DJ'in çalma listesinden şarkı çıkarma
function removeFromDjPlaylist(button) {
    const songName = button.parentElement.textContent.replace(' ❌', '');
    console.log('➖ DJ çalma listesinden şarkı çıkarılıyor:', songName);
    
    button.parentElement.remove();
    
    // Global değişkeni güncelle
    const index = currentDjPlaylistData.indexOf(songName);
    if (index > -1) {
        currentDjPlaylistData.splice(index, 1);
        console.log('✅ DJ global çalma listesi güncellendi:', currentDjPlaylistData);
    }
    
    if (currentDjPlaylistList.children.length === 0) {
        currentDjPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    }
    saveDjPlaylistButton.style.display = 'inline';
}

// DJ'in çalma listesini temizleme
clearDjPlaylistButton.addEventListener('click', () => {
    currentDjPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    saveDjPlaylistButton.style.display = 'inline';
});

// DJ'in çalma listesini kaydetme
saveDjPlaylistButton.addEventListener('click', () => {
    const playlist = Array.from(currentDjPlaylistList.children)
        .map(li => li.textContent.replace(' ❌', ''))
        .filter(song => song !== 'Çalma listesi boş.');
    
    socket.emit('update_dj_playlist', { djUsername: currentDjUsername, newPlaylist: playlist });
    saveDjPlaylistButton.style.display = 'none';
    alert('Çalma listeniz güncellendi!');
});

// DJ şarkı atlama
skipDjButton.addEventListener('click', () => {
    socket.emit('skip_dj_song', { djUsername: currentDjUsername });
});

// --- DJ Arama ve Sürükle-Bırak Fonksiyonları ---
function setupDjSearchFunctionality() {
    console.log('🔍 DJ arama fonksiyonları ayarlanıyor...');
    
    // Chat'in verdiği basit script - doğrudan uygulama
    const searchInput = document.getElementById('available-songs-search-dj');
    const songList = document.getElementById('available-songs-list-dj');
    
    if (searchInput && songList) {
        console.log('✅ DJ arama elementleri bulundu');
        
        searchInput.addEventListener('input', function() {
            const searchTerm = this.value.toLowerCase();
            const songs = songList.querySelectorAll('li');
            
            console.log(`🔍 Arama terimi: "${searchTerm}", Bulunan şarkı sayısı: ${songs.length}`);
            
            songs.forEach(song => {
                const songText = song.textContent.toLowerCase();
                const shouldShow = songText.includes(searchTerm);
                song.style.display = shouldShow ? '' : 'none';
                
                if (shouldShow) {
                    console.log(`✅ Gösterilen şarkı: "${song.textContent}"`);
                }
            });
        });
        
        // Escape tuşu ile temizle
        searchInput.addEventListener('keyup', function(e) {
            if (e.key === 'Escape') {
                this.value = '';
                const songs = songList.querySelectorAll('li');
                songs.forEach(song => {
                    song.style.display = '';
                });
                console.log('🔄 Arama temizlendi');
            }
        });
        
        console.log('✅ DJ arama fonksiyonu ayarlandı');
    } else {
        console.error('❌ DJ arama elementleri bulunamadı');
        console.log('Aranan elementler:', {
            searchInput: searchInput,
            songList: songList
        });
    }
    
    // Çalma listesi arama fonksiyonu
    const playlistSearch = document.getElementById('playlist-search-dj');
    const playlistList = document.getElementById('current-dj-playlist-list');
    
    if (playlistSearch && playlistList) {
        console.log('✅ DJ çalma listesi arama elementleri bulundu');
        
        playlistSearch.addEventListener('input', function() {
            const searchTerm = this.value.toLowerCase();
            const songs = playlistList.querySelectorAll('li');
            
            console.log(`🔍 Çalma listesi arama terimi: "${searchTerm}", Bulunan şarkı sayısı: ${songs.length}`);
            
            songs.forEach(song => {
                const songText = song.textContent.toLowerCase();
                const shouldShow = songText.includes(searchTerm);
                song.style.display = shouldShow ? '' : 'none';
                
                if (shouldShow) {
                    console.log(`✅ Gösterilen çalma listesi şarkısı: "${song.textContent}"`);
                }
            });
        });
        
        // Escape tuşu ile temizle
        playlistSearch.addEventListener('keyup', function(e) {
            if (e.key === 'Escape') {
                this.value = '';
                const songs = playlistList.querySelectorAll('li');
                songs.forEach(song => {
                    song.style.display = '';
                });
                console.log('🔄 Çalma listesi arama temizlendi');
            }
        });
        
        console.log('✅ DJ çalma listesi arama fonksiyonu ayarlandı');
    } else {
        console.error('❌ DJ çalma listesi arama elementleri bulunamadı');
        console.log('Aranan elementler:', {
            playlistSearch: playlistSearch,
            playlistList: playlistList
        });
    }
    
    console.log('✅ DJ arama fonksiyonları ayarlandı');
    
    // Ses efektleri butonlarını ayarla
    setupDjSoundEffectButtons();
}

// DJ ses efektleri butonlarını ayarla
function setupDjSoundEffectButtons() {
    const soundEffectButtons = document.querySelectorAll('.sound-effect-btn');
    
    soundEffectButtons.forEach(button => {
        button.addEventListener('click', function() {
            const effect = this.getAttribute('data-effect');
            console.log(`🎵 DJ ses efekti çalınıyor: ${effect}`);
            
            // Sunucuya ses efekti gönder
            if (socket) {
                socket.emit('play_sound_effect', {
                    effect: effect,
                    timestamp: Date.now()
                });
            }
            
            // Buton animasyonu
            this.style.transform = 'scale(0.95)';
            setTimeout(() => {
                this.style.transform = 'scale(1)';
            }, 150);
        });
    });
    
    console.log('✅ DJ ses efektleri butonları ayarlandı');
}

function setupDjDragAndDrop() {
    const sortableList = document.querySelector('#current-dj-playlist-list.sortable');
    if (!sortableList) return;
    
    let draggedElement = null;
    let draggedIndex = -1;
    
    // Sürükle başlatma
    sortableList.addEventListener('dragstart', (e) => {
        if (e.target.tagName === 'LI' && e.target.dataset.song) {
            draggedElement = e.target;
            draggedIndex = Array.from(sortableList.children).indexOf(e.target);
            e.target.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/html', e.target.outerHTML);
        }
    });
    
    // Sürükle bitirme
    sortableList.addEventListener('dragend', (e) => {
        if (e.target.classList.contains('dragging')) {
            e.target.classList.remove('dragging');
        }
    });
    
    // Sürükle üzerinde
    sortableList.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        
        const targetLi = e.target.closest('li');
        if (targetLi && targetLi !== draggedElement) {
            const rect = targetLi.getBoundingClientRect();
            const midY = rect.top + rect.height / 2;
            
            if (e.clientY < midY) {
                targetLi.classList.add('drag-over');
            } else {
                targetLi.classList.remove('drag-over');
            }
        }
    });
    
    // Sürükle bırakma
    sortableList.addEventListener('drop', (e) => {
        e.preventDefault();
        
        const targetLi = e.target.closest('li');
        if (targetLi && draggedElement && draggedElement.dataset.song) {
            const targetIndex = Array.from(sortableList.children).indexOf(targetLi);
            const songName = draggedElement.dataset.song;
            
            // Mevcut çalma listesini al
            const currentPlaylist = Array.from(sortableList.children)
                .map(li => li.dataset.song)
                .filter(song => song);
            
            // Çalma listesini güncelle
            const songIndex = currentPlaylist.indexOf(songName);
            if (songIndex !== -1) {
                currentPlaylist.splice(songIndex, 1);
                currentPlaylist.splice(targetIndex, 0, songName);
                
                // Sunucuya yeni sırayı gönder
                socket.emit('update_dj_playlist', { 
                    djUsername: currentDjUsername, 
                    newPlaylist: currentPlaylist 
                });
                console.log('DJ çalma listesi sırası güncellendi:', currentPlaylist);
                
                // Listeyi yeniden render et
                updateDjPlaylist(currentPlaylist);
            }
        }
        
        // Sınıfları temizle
        sortableList.querySelectorAll('li').forEach(li => {
            li.classList.remove('drag-over');
        });
    });
    
    // Sürükle çıkış
    sortableList.addEventListener('dragleave', (e) => {
        const targetLi = e.target.closest('li');
        if (targetLi) {
            targetLi.classList.remove('drag-over');
        }
    });
}

// DJ çıkış yapma
djLogoutButton.addEventListener('click', () => {
    localStorage.removeItem('djUsername');
    window.location.href = '/dj-login';
});

// DJ için play_song event'i (senkronize)
socket.on('play_song', (data) => {
    if (data.channelId === currentDjUsername) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncDjServerTime(data.serverTime);
        }
        
        // Sol panel güncellemeleri - sadece görsel, ses çalmaz
        const currentSongElement = document.getElementById('dj-current-song');
        if (currentSongElement) {
            currentSongElement.textContent = data.songName;
        }
        
        // Gerçek süreyi kullan
        currentDjDuration = data.estimatedDuration || 0;
        currentDjPosition = getDjSyncedPosition(data.songStartTime, data.serverTime);
        updateDjTimeDisplay();
        updateDjProgressBar();
        
        // Sağ panel audio player'ını da güncelle
        djCurrentPosition = currentDjPosition;
        djTotalDuration = currentDjDuration;
        
        // Sağ panel güncellemeleri - DJ'in kendi kanalı için
        document.getElementById('dj-current-song-display').textContent = data.songName;
        
        // Audio player'ı güncelle
        const songPath = `/muziklerim/${data.songName}`;
        if (djAudioPlayer.src !== songPath) {
            djAudioPlayer.src = songPath;
            djAudioPlayer.load();
        }
        
        // Senkronizasyon timer'ını başlat
        if (djSyncInterval) {
            clearInterval(djSyncInterval);
        }
        djSyncInterval = setInterval(() => {
            if (isDjPlaying && data.songStartTime) {
                currentDjPosition = getDjSyncedPosition(data.songStartTime, data.serverTime);
                djCurrentPosition = currentDjPosition;
                updateDjTimeDisplay();
                updateDjProgressBar();
            }
        }, 1000);
        
        // Şarkı başladığında otomatik çal
        djAudioPlayer.addEventListener('canplay', function onCanPlay() {
            djAudioPlayer.removeEventListener('canplay', onCanPlay);
            djAudioPlayer.play().then(() => {
                djIsPlaying = true;
                isDjPlaying = true;
                document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot playing';
                document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Çalıyor';
                console.log('✅ DJ paneli audio player başlatıldı:', data.songName);
            }).catch(error => {
                console.error('❌ DJ paneli audio player hatası:', error);
            });
        }, { once: true });
        
        // Süre bilgisini güncelle
        djAudioPlayer.addEventListener('loadedmetadata', function onLoadedMetadata() {
            djAudioPlayer.removeEventListener('loadedmetadata', onLoadedMetadata);
            djTotalDuration = djAudioPlayer.duration;
            updateDjTimeDisplay();
        }, { once: true });
    }
});

// Kanal duraklatma eventi - DJ'in kendi kanalı için (senkronize)
socket.on('channel_paused', (data) => {
    if (data.channelId === currentDjUsername) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncDjServerTime(data.serverTime);
        }
        
        // Sağ paneldeki sesi de durdur
        djAudioPlayer.pause();
        djIsPlaying = false;
        isDjPlaying = false;
        
        // Senkronizasyon timer'ını durdur
        if (djSyncInterval) {
            clearInterval(djSyncInterval);
            djSyncInterval = null;
        }
        
        document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot connected';
        document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Kanal duraklatıldı';
    }
});

// Kanal devam etme eventi - DJ'in kendi kanalı için (senkronize)
socket.on('channel_resumed', (data) => {
    if (data.channelId === currentDjUsername) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncDjServerTime(data.serverTime);
        }
        
        // Sağ paneldeki sesi de başlat
        djAudioPlayer.play().then(() => {
            djIsPlaying = true;
            isDjPlaying = true;
            document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot playing';
            document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Çalıyor';
        }).catch(error => {
            console.error('❌ DJ paneli audio player devam etme hatası:', error);
        });
    }
});

// Kanal sarma eventi - pozisyon güncellemesi (senkronize)
socket.on('channel_seeked', (data) => {
    console.log('DJ Panel - channel_seeked alındı:', data);
    if (data.channelId === currentDjUsername) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncDjServerTime(data.serverTime);
        }
        
        // DJ kontrolleri için pozisyonu güncelle
        currentDjPosition = data.currentPosition;
        updateDjTimeDisplay();
        updateDjProgressBar();
        
        // Sağ panel için pozisyonu güncelle
        djCurrentPosition = data.currentPosition;
        djAudioPlayer.currentTime = data.currentPosition; // Audio player pozisyonunu da güncelle
        updateDjTimeDisplay();
        updateDjProgressBar();
        
        // Senkronizasyon timer'ını yeniden başlat
        if (djSyncInterval) {
            clearInterval(djSyncInterval);
        }
        // Timer'ı yeniden başlatmak için play_song event'ini bekleyeceğiz
    }
});

// Kanal durumu alma eventi----------------------------------------------------------
socket.on('channel_status', (data) => {
    console.log('DJ Panel - channel_status alındı:', data);
    console.log('DJ Panel - currentDjUsername:', currentDjUsername);
    console.log('DJ Panel - data.channelId:', data.channelId);
    
    // DJ paneli sadece kendi kanalını dinler
    if (data.channelId === currentDjUsername) {
        if (data.currentSong) {
            document.getElementById('dj-current-song-display').textContent = data.currentSong;
            
            // Audio player'ı güncelle
            const songPath = `/muziklerim/${data.currentSong}`;
            djAudioPlayer.src = songPath;
            djAudioPlayer.load();
            
            // Mevcut pozisyonu ayarla
            if (data.currentPosition && data.estimatedDuration) {
                djCurrentPosition = data.currentPosition;
                djTotalDuration = data.estimatedDuration;
                
                // Audio player yüklendiğinde pozisyonu ayarla
                djAudioPlayer.addEventListener('loadedmetadata', function onLoadedMetadata() {
                    djAudioPlayer.removeEventListener('loadedmetadata', onLoadedMetadata);
                    
                    // Pozisyonu ayarla (saniye cinsinden)
                    djAudioPlayer.currentTime = data.currentPosition;
                    updateDjTimeDisplay();
                    updateDjProgressBar();
                }, { once: true });
            }
            
            // Kanal çalıyorsa sesi başlat
            if (data.isPlaying) {
                djAudioPlayer.addEventListener('canplay', function onCanPlay() {
                    djAudioPlayer.removeEventListener('canplay', onCanPlay);
                    djAudioPlayer.play();
                    djIsPlaying = true;
                    document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot playing';
                    document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Çalıyor';
                }, { once: true });
            } else {
                document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot connected';
                document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Kanal duraklatılmış';
            }
        } else {
            document.getElementById('dj-current-song-display').textContent = 'Şarkı yok';
            djAudioPlayer.src = '';
            djIsPlaying = false;
            djCurrentPosition = 0;
            djTotalDuration = 0;
            document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot';
            document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Şarkı yok';
        }
    }
});

// Şarkı kontrol olayları
socket.on('channel_paused', (data) => {
    if (data.channelId === currentDjUsername) {
        isDjPlaying = false;
        playPauseDjButton.textContent = '▶️ Çal';
        
        // Sağ paneldeki audio player'ı da duraklat
        djAudioPlayer.pause();
        djIsPlaying = false;
        document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot connected';
        document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Kanal duraklatılmış';
    }
});

socket.on('channel_resumed', (data) => {
    if (data.channelId === currentDjUsername) {
        isDjPlaying = true;
        playPauseDjButton.textContent = '⏸️ Duraklat';
        
        // Sağ paneldeki audio player'ı da başlat
        djAudioPlayer.play();
        djIsPlaying = true;
        document.getElementById('dj-status-indicator').querySelector('.status-dot').className = 'status-dot playing';
        document.getElementById('dj-status-indicator').querySelector('.status-text').textContent = 'Çalıyor';
    }
});

socket.on('channel_seeked', (data) => {
    if (data.channelId === currentDjUsername) {
        currentDjPosition = data.currentPosition;
        updateDjTimeDisplay();
        updateDjProgressBar();
    }
});

// DJ için senkronize play_song event'i----------------------------------------------------------
socket.on('play_song_sync', (data) => {
    console.log('🎵 DJ paneli senkronize play_song event alındı:', data);
    
    if (data.channelId === currentDjUsername) {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncDjServerTime(data.serverTime);
        }
        
        // Sol panel güncellemesi
        if (djCurrentSong) {
            djCurrentSong.textContent = data.songName;
        }
        
        // Gerçek süreyi kullan
        currentDjDuration = data.estimatedDuration || 0;
        
        console.log('🎵 DJ paneli audio player durumu:', {
            djAudioPlayer: !!djAudioPlayer,
            songUrl: data.songUrl,
            songName: data.songName,
            startDelay: data.startDelay
        });
        
        // DJ audio player'ını güncelle
        if (djAudioPlayer) {
            console.log('🎵 DJ paneli audio player güncelleniyor:', data.songUrl);
            
            // Eğer aynı şarkı çalıyorsa, audio player'ı değiştirme
            if (djAudioPlayer.src === data.songUrl && !djAudioPlayer.paused) {
                console.log('🎵 DJ paneli aynı şarkı çalıyor, audio player değiştirilmiyor');
                return;
            }
            
            // DJ paneli gibi load() çağır
            if (djAudioPlayer.src !== data.songUrl) {
                djAudioPlayer.src = data.songUrl;
                djAudioPlayer.load();
            }
            
            // Başlangıç gecikmesini hesapla
            const now = Date.now();
            const timeUntilStart = data.songStartTime - now;
            
            console.log(`⏰ DJ paneli şarkı ${timeUntilStart}ms sonra başlayacak`);
            
            // DJ paneli gibi canplay event listener kullan
            djAudioPlayer.addEventListener('canplay', function onCanPlay() {
                djAudioPlayer.removeEventListener('canplay', onCanPlay);
                
                // Planlanan zamanda başlat
                setTimeout(() => {
                    djAudioPlayer.play().then(() => {
                        djIsPlaying = true;
                        isDjPlaying = true;
                        
                        // Status güncelle
                        const statusDot = document.getElementById('dj-status-indicator')?.querySelector('.status-dot');
                        const statusText = document.getElementById('dj-status-indicator')?.querySelector('.status-text');
                        if (statusDot) statusDot.className = 'status-dot playing';
                        if (statusText) statusText.textContent = 'Çalıyor (Senkronize)';
                        
                        console.log('✅ DJ paneli audio player senkronize başlatıldı:', data.songName);
                    }).catch(error => {
                        console.error('❌ DJ paneli audio player hatası:', error);
                    });
                }, Math.max(0, timeUntilStart));
            }, { once: true });
            
            // Süre bilgisini güncelle
            djAudioPlayer.addEventListener('loadedmetadata', function onLoadedMetadata() {
                djAudioPlayer.removeEventListener('loadedmetadata', onLoadedMetadata);
                djTotalDuration = djAudioPlayer.duration;
                updateDjTimeDisplay();
            }, { once: true });
        } else {
            console.error('❌ DJ paneli audio player bulunamadı!');
        }
        
        updateDjTimeDisplay();
        updateDjProgressBar();
        
        // Sağ panel güncellemeleri - DJ'in kendi kanalı için
        document.getElementById('dj-current-song-display').textContent = data.songName;
    }
});

// Server'dan gelen progress güncellemesi (DJ) - SADECE PROGRESS BAR İÇİN
socket.on('sync_progress', (data) => {
    if (data.channelId === currentDjUsername) {
        // Sadece progress bar'ı güncelle, audio player'ı bozma
        currentDjPosition = data.currentPosition;
        currentDjDuration = data.totalDuration;
        
        updateDjTimeDisplay();
        updateDjProgressBar();
        
        // Audio player'ı sadece çok büyük fark varsa düzelt (5 saniyeden fazla)
        if (djAudioPlayer && !djAudioPlayer.paused) {
            const timeDiff = Math.abs(djAudioPlayer.currentTime - data.currentPosition);
            if (timeDiff > 5) {
                console.log(`🔄 DJ audio player pozisyonu düzeltiliyor: ${djAudioPlayer.currentTime}s -> ${data.currentPosition}s`);
                djAudioPlayer.currentTime = data.currentPosition;
            }
        }
    }
});

// Periyodik olarak DJ durumunu güncelle
setInterval(() => {
    if (isLoggedIn) {
        socket.emit('get_dj_radio_status', currentDjUsername, (status) => {
            updateDjRadioStatus(status);
        });
    }
}, 3000); // 3 saniyede bir güncelle

// Sayfa yüklendiğinde DJ giriş kontrolü yap
document.addEventListener('DOMContentLoaded', () => {
    // Socket bağlantısının kurulmasını bekle
    socket.on('connect', () => {
        checkDjLogin();
    });
    
    // Bağlantı kesilirse yeniden bağlan
    socket.on('disconnect', () => {
        console.log('DJ paneli bağlantısı kesildi, yeniden bağlanılıyor...');
        
        // Timer'ları temizle
        if (djSyncInterval) {
            clearInterval(djSyncInterval);
            djSyncInterval = null;
        }
    });
});

// Sayfa kapatılırken temizlik
window.addEventListener('beforeunload', () => {
    if (djSyncInterval) {
        clearInterval(djSyncInterval);
    }
});






// --- DJ Mikrofon Kontrolü -------------------------------------------------------------

// DJ Mikrofon elementleri
const djMicToggleBtn = document.getElementById('dj-mic-toggle-btn');
const djMicStatus = document.getElementById('dj-mic-status');
const djMicVolumeSlider = document.getElementById('dj-mic-volume-slider');
const djMicVolumeDisplay = document.getElementById('dj-mic-volume-display');

// DJ Mikrofon açma/kapama
djMicToggleBtn.addEventListener('click', async () => {
    if (!isDjMicActive) {
        await startDjMicrophone();
    } else {
        stopDjMicrophone();
    }
});

// DJ Mikrofon ses seviyesi kontrolü
djMicVolumeSlider.addEventListener('input', (e) => {
    const volume = e.target.value / 100;
    djMicVolumeDisplay.textContent = `${e.target.value}%`;
    
    if (djMicGainNode) {
        djMicGainNode.gain.value = volume;
    }
});

// DJ Konuşma sırasında şarkı sesi kontrolü
const djTalkMusicVolumeSlider = document.getElementById('dj-talk-music-volume-slider');
const djTalkMusicVolumeDisplay = document.getElementById('dj-talk-music-volume-display');

djTalkMusicVolumeSlider.addEventListener('input', (e) => {
    djTalkMusicVolume = e.target.value / 100;
    djTalkMusicVolumeDisplay.textContent = `${e.target.value}%`;
    
    // Eğer mikrofon aktifse, şarkı sesini hemen güncelle
    if (isDjMicActive && djAudioPlayer) {
        djAudioPlayer.volume = djTalkMusicVolume;
    }
});

// DJ Mikrofonu başlat
async function startDjMicrophone() {
    try {
        // Mikrofon izni iste
        djMicStream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            } 
        });
        
        // Audio context oluştur
        djMicAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = djMicAudioContext.createMediaStreamSource(djMicStream);
        
        // Gain node oluştur (ses seviyesi kontrolü için)
        djMicGainNode = djMicAudioContext.createGain();
        djMicGainNode.gain.value = djMicVolumeSlider.value / 100;
        
        // Mikrofonu bağla
        source.connect(djMicGainNode);
        djMicGainNode.connect(djMicAudioContext.destination);
        
        // Şarkı sesini kıs
        if (djAudioPlayer) {
            djOriginalMusicVolume = djAudioPlayer.volume;
            djAudioPlayer.volume = djTalkMusicVolume; // Ayarlanan konuşma sesi seviyesini kullan
        }
        
        // Sunucuya mikrofon durumunu bildir
        socket.emit('dj_mic_status', { active: true, djUsername: currentDjUsername });
        
        // Mikrofon sesini sunucuya gönder
        const processor = djMicAudioContext.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
            const inputData = event.inputBuffer.getChannelData(0);
            // Audio data'yı sunucuya gönder
            socket.emit('dj_mic_audio', { audioData: inputData, djUsername: currentDjUsername });
        };
        
        source.connect(processor);
        processor.connect(djMicAudioContext.destination);
        
        // UI'yi güncelle
        isDjMicActive = true;
        djMicToggleBtn.textContent = '🔇 Mikrofonu Kapat';
        djMicToggleBtn.classList.add('active');
        djMicStatus.textContent = 'Açık';
        djMicStatus.classList.add('active');
        
        console.log('DJ Mikrofon başlatıldı');
        
    } catch (error) {
        console.error('DJ Mikrofon başlatılamadı:', error);
        alert('Mikrofon erişimi reddedildi veya mikrofon bulunamadı.');
    }
}

// DJ Mikrofonu durdur
function stopDjMicrophone() {
    if (djMicStream) {
        djMicStream.getTracks().forEach(track => track.stop());
        djMicStream = null;
    }
    
    if (djMicAudioContext) {
        djMicAudioContext.close();
        djMicAudioContext = null;
        djMicGainNode = null;
    }
    
    // Şarkı sesini geri yükselt
    if (djAudioPlayer) {
        djAudioPlayer.volume = djOriginalMusicVolume;
    }
    
    // Sunucuya mikrofon durumunu bildir
    socket.emit('dj_mic_status', { active: false, djUsername: currentDjUsername });
    
    // UI'yi güncelle
    isDjMicActive = false;
    djMicToggleBtn.textContent = '🎤 Mikrofonu Aç';
    djMicToggleBtn.classList.remove('active');
    djMicStatus.textContent = 'Kapalı';
    djMicStatus.classList.remove('active');
    
    console.log('DJ Mikrofon durduruldu');
}

// --- DJ Müzik Yönetimi ---

// DJ Müzik yönetimi elementleri
const djMusicFileInput = document.getElementById('dj-music-file');
const djUploadButton = document.getElementById('dj-upload-button');
const djUploadMessage = document.getElementById('dj-upload-message');
const djSongsList = document.getElementById('dj-songs-list');

// DJ Dosya yükleme
djUploadButton.addEventListener('click', async () => {
    const files = djMusicFileInput.files;
    if (files.length === 0) {
        djUploadMessage.textContent = 'Lütfen dosya seçin.';
        djUploadMessage.className = 'message error';
        return;
    }

    const formData = new FormData();
    for (let file of files) {
        formData.append('musicFiles', file);
    }

    try {
        djUploadMessage.textContent = 'Dosyalar yükleniyor...';
        djUploadMessage.className = 'message';

        const response = await fetch('/upload-music', {
            method: 'POST',
            body: formData
        });

        const result = await response.json();

        if (result.success) {
            djUploadMessage.textContent = `${result.uploadedFiles.length} dosya başarıyla yüklendi!`;
            djUploadMessage.className = 'message success';
            djMusicFileInput.value = '';
            loadDjSongs();
        } else {
            djUploadMessage.textContent = 'Dosya yükleme hatası: ' + result.message;
            djUploadMessage.className = 'message error';
        }
    } catch (error) {
        djUploadMessage.textContent = 'Dosya yükleme hatası: ' + error.message;
        djUploadMessage.className = 'message error';
    }
});

// DJ Şarkıları yükle
function loadDjSongs() {
    fetch('/get-music-files?type=dj')
        .then(response => response.json())
        .then(data => {
            if (data.success) {
                renderDjSongsList(djSongsList, data.files, 'dj');
            } else {
                console.error('DJ Şarkıları yüklenemedi:', data.message);
            }
        })
        .catch(error => {
            console.error('DJ Şarkıları yükleme hatası:', error);
        });
}

// DJ Şarkı listesini render et
function renderDjSongsList(container, files, type) {
    container.innerHTML = '';
    
    if (files.length === 0) {
        container.innerHTML = '<li>Henüz şarkı yok.</li>';
        return;
    }
    
    files.forEach(file => {
        const li = document.createElement('li');
        li.innerHTML = `
            <div class="song-info">
                <div class="song-title">${file.name}</div>
                <div class="song-size">${formatFileSize(file.size)}</div>
            </div>
            <div class="song-actions">
                <button class="play-btn" onclick="playDjSong('${file.name}', '${type}')">▶️ Çal</button>
                <button class="delete-btn" onclick="deleteDjSong('${file.name}', '${type}')">🗑️ Sil</button>
            </div>
        `;
        container.appendChild(li);
    });
}

// DJ Şarkı çal
function playDjSong(songName, type) {
    if (type === 'dj') {
        socket.emit('add_song_to_dj_playlist', { songName });
        console.log('DJ Şarkısı çalma listesine eklendi:', songName);
    }
}

// DJ Şarkı sil
async function deleteDjSong(songName, type) {
    if (!confirm(`"${songName}" şarkısını silmek istediğinizden emin misiniz?`)) {
        return;
    }

    try {
        const response = await fetch('/delete-music-file', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ songName, type })
        });

        const result = await response.json();

        if (result.success) {
            console.log('DJ Şarkısı silindi:', songName);
            loadDjSongs();
        } else {
            alert('Şarkı silme hatası: ' + result.message);
        }
    } catch (error) {
        console.error('DJ Şarkı silme hatası:', error);
        alert('Şarkı silme hatası: ' + error.message);
    }
}

// Dosya boyutu formatla
function formatFileSize(bytes) {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}

// Sayfa yüklendiğinde DJ şarkılarını yükle
document.addEventListener('DOMContentLoaded', () => {
    if (djPanelContainer.style.display !== 'none') {
        loadDjSongs();
    }
});

// Sayfa kapatılırken DJ mikrofonu temizle
window.addEventListener('beforeunload', () => {
    if (isDjMicActive) {
        stopDjMicrophone();
    }
});

// Ses Efektleri Sistemi

// Ses efektlerini yükle
async function loadSoundEffects() {
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        
        for (let [key, effect] of Object.entries(soundEffects)) {
            try {
                const response = await fetch(effect.file);
                const arrayBuffer = await response.arrayBuffer();
                const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                soundBuffers[key] = audioBuffer;
                console.log(`✅ DJ Ses efekti yüklendi: ${effect.name}`);
            } catch (error) {
                console.warn(`⚠️ DJ Ses efekti yüklenemedi: ${effect.name}`, error);
            }
        }
    } catch (error) {
        console.error('❌ DJ AudioContext oluşturulamadı:', error);
    }
}

// Ses efekti çal
function playSoundEffect(effectKey) {
    if (!audioContext || !soundBuffers[effectKey]) {
        console.warn(`⚠️ DJ Ses efekti bulunamadı: ${effectKey}`);
        return;
    }
    
    try {
        const source = audioContext.createBufferSource();
        const gainNode = audioContext.createGain();
        
        source.buffer = soundBuffers[effectKey];
        source.connect(gainNode);
        gainNode.connect(audioContext.destination);
        
        // Ses seviyesini ayarla
        gainNode.gain.value = 0.3; // %30 ses seviyesi
        
        source.start(0);
        console.log(`🎵 DJ Ses efekti çalınıyor: ${soundEffects[effectKey].name}`);
        
        // Socket.IO ile diğer kullanıcılara bildir
        if (socket) {
            socket.emit('play_sound_effect', {
                effect: effectKey,
                timestamp: Date.now()
            });
        }
    } catch (error) {
        console.error('❌ DJ Ses efekti çalınamadı:', error);
    }
}

// Ses efektleri UI'sını oluştur
function createSoundEffectsUI() {
    const djPanel = document.getElementById('dj-panel-container');
    if (!djPanel) return;
    
    // Ses efektleri bölümü
    const soundEffectsSection = document.createElement('div');
    soundEffectsSection.className = 'sound-effects-section';
    soundEffectsSection.innerHTML = `
        <h3>🎵 Ses Efektleri</h3>
        <div class="sound-effects-grid">
            ${Object.entries(soundEffects).map(([key, effect]) => `
                <button class="sound-effect-btn" data-effect="${key}">
                    🔊 ${effect.name}
                </button>
            `).join('')}
        </div>
        <div class="sound-effects-info">
            <p>💡 Ses efektleri tüm dinleyicilere gönderilir</p>
        </div>
    `;
    
    // DJ panelinin sonuna ekle
    djPanel.appendChild(soundEffectsSection);
    
    // Event listener'ları ekle
    document.querySelectorAll('.sound-effect-btn').forEach(btn => {
        btn.addEventListener('click', function() {
            const effectKey = this.dataset.effect;
            playSoundEffect(effectKey);
            
            // Buton animasyonu
            this.style.transform = 'scale(0.95)';
            setTimeout(() => {
                this.style.transform = 'scale(1)';
            }, 100);
        });
    });
}
