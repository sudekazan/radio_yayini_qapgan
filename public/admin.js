// public/admin.js

// Socket.IO bağlantısı
const socket = io({ auth: { isAdmin: true } });

// Global değişkenler
let allAvailableSongs = [];
let currentGeneralPlaylistData = [];
let isGeneralPlaying = false;
let currentGeneralPosition = 0;
let currentGeneralDuration = 0;

// Admin için yeni değişkenler - DJ paneli gibi
let isAdminStreamMode = false;
let adminStreamPlayer = null;
let adminAudioPlayer = null;
let adminIsPlaying = false;
let adminCurrentChannel = 'general';

// Admin çalma listesi için yeni değişkenler - DJ paneli gibi
let adminCurrentPosition = 0;
let adminTotalDuration = 0;
let adminSavePlaylistButton = null; // Yeni kaydetme butonu

// Stream tabanlı audio player sistemi
let isStreamMode = false;

// Stream modunu kontrol et - DJ paneli gibi
async function checkAdminStreamAvailability() {
    return new Promise((resolve) => {
        const testStream = new Audio();
        // Admin için doğru port ve kanal
        testStream.src = `http://localhost:8000/${adminCurrentChannel}`;
        testStream.addEventListener('canplay', () => {
            isAdminStreamMode = true;
            resolve(true);
        });
        testStream.addEventListener('error', () => {
            isAdminStreamMode = false;
            resolve(false);
        });
        testStream.load();
    });
}

// Hibrit admin audio player setup - DJ paneli gibi
async function setupHybridAdminAudioPlayer() {
    const streamAvailable = await checkAdminStreamAvailability();
    
    if (streamAvailable) {
        console.log('🎵 Admin Stream modu aktif');
        adminStreamPlayer = new Audio();
        adminStreamPlayer.src = `http://localhost:8000/${adminCurrentChannel}`;
        adminStreamPlayer.volume = 1.0;
        
        // Stream event listeners - DJ paneli gibi
        adminStreamPlayer.addEventListener('canplay', () => {
            console.log('✅ Admin stream çalmaya hazır');
            adminIsPlaying = true;
            isGeneralPlaying = true;
            if (statusDot) statusDot.className = 'status-dot playing';
            if (statusText) statusText.textContent = 'Çalıyor (Stream)';
        });
        
        adminStreamPlayer.addEventListener('error', () => {
            console.log('❌ Admin Stream hatası, dosya moduna geçiliyor');
            setupFileBasedAdminAudioPlayer();
        });
        
        adminStreamPlayer.load();
        adminStreamPlayer.play().catch(error => {
            console.error('❌ Admin Stream başlatma hatası:', error);
            isAdminStreamMode = false;
            setupFileBasedAdminAudioPlayer();
        });
    } else {
        console.log('📁 Admin Dosya modu aktif');
        setupFileBasedAdminAudioPlayer();
    }
}

// Dosya tabanlı audio player (mevcut sistem)
function setupFileBasedAdminAudioPlayer() {
    console.log('�� Admin paneli dosya tabanlı sisteme geçiliyor...');
    adminAudioPlayer = new Audio();
    adminAudioPlayer.volume = 1.0;
    // ... DJ paneli gibi event listeners
}

// Admin Stream durumu güncelleme - DJ paneli gibi
function updateAdminStreamStatus(status) {
    const statusDot = document.getElementById('admin-status-indicator')?.querySelector('.status-dot');
    const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
    
    if (statusDot) {
        statusDot.className = `status-dot ${status === 'Çalıyor' ? 'playing' : ''}`;
    }
    if (statusText) {
        statusText.textContent = `${status} ${isAdminStreamMode ? '(Stream)' : '(Dosya)'}`;
    }
}

// Admin kanal değiştirme - DJ paneli gibi
function changeAdminChannel(channelId) {
    adminCurrentChannel = channelId;
    
    if (isAdminStreamMode && adminStreamPlayer) {
        adminStreamPlayer.pause();
        adminStreamPlayer.src = `http://localhost:8000/${channelId}`;
        adminStreamPlayer.load();
        adminStreamPlayer.play().catch(error => {
            console.error('❌ Admin Stream kanal değiştirme hatası:', error);
        });
    } else if (adminAudioPlayer) {
        // Mevcut dosya tabanlı sistem
        adminAudioPlayer.pause();
        socket.emit('get_channel_status', { channelId: adminCurrentChannel });
    }
    
    const currentChannelElement = document.getElementById('admin-current-channel');
    if (currentChannelElement) {
        currentChannelElement.textContent = channelId === 'general' ? 'Ana Kanal' : channelId;
    }
}

// Senkronizasyon için değişkenler
let serverTimeOffset = 0;
let lastServerTime = 0;
let adminSyncInterval = null;

// Mikrofon kontrolü için değişkenler
let micStream = null;
let micAudioContext = null;
let micGainNode = null;
let isMicActive = false;
let originalMusicVolume = 1.0;
let talkMusicVolume = 0.3;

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
let loginContainer, adminPanel, adminPasswordInput, loginButton, loginMessage;
let newDjUsernameInput, newDjPasswordInput, addDjButton, addDjMessage, djList, activityLogList;
let generalCurrentSongSpan, skipGeneralButton, djChannelStatusesDiv;
let playPauseGeneralButton, generalProgressBar, generalTimeDisplay;
let availableSongsList, currentGeneralPlaylistList, clearGeneralPlaylistButton;

// Socket bağlantı durumunu kontrol et
socket.on('connect', () => {
    console.log('✅ Socket.IO bağlantısı kuruldu:', socket.id);
    // Bağlantı kurulduktan sonra verileri yükle
    if (adminPanel && adminPanel.style.display !== 'none') {
        loadAdminData();
    }
});

socket.on('disconnect', () => {
    console.log('❌ Socket.IO bağlantısı kesildi');
    
    // Timer'ları temizle
    if (adminSyncInterval) {
        clearInterval(adminSyncInterval);
        adminSyncInterval = null;
    }
});

// Sayfa kapatılırken temizlik
window.addEventListener('beforeunload', () => {
    if (adminSyncInterval) {
        clearInterval(adminSyncInterval);
    }
});

socket.on('connect_error', (error) => {
    console.error('❌ Socket.IO bağlantı hatası:', error);
});

// DOM elementlerini yükle
function loadDOMElements() {
    console.log('🔍 DOM elementleri yükleniyor...');
    
    loginContainer = document.getElementById('login-container');
    adminPanel = document.getElementById('admin-panel');
    adminPasswordInput = document.getElementById('admin-password');
    loginButton = document.getElementById('login-button');
    loginMessage = document.getElementById('login-message');

    // Admin Paneli DJ Yönetimi elementleri
    newDjUsernameInput = document.getElementById('new-dj-username');
    newDjPasswordInput = document.getElementById('new-dj-password');
    addDjButton = document.getElementById('add-dj-button');
    addDjMessage = document.getElementById('add-dj-message');
    djList = document.getElementById('dj-list');
    activityLogList = document.getElementById('activity-log-list');

    // Radyo Durumu elementleri
    generalCurrentSongSpan = document.getElementById('general-current-song');
    skipGeneralButton = document.getElementById('skip-general-button');
    djChannelStatusesDiv = document.getElementById('dj-channel-statuses');

    // Ana Kanal Kontrol Butonları
    playPauseGeneralButton = document.getElementById('play-pause-general');
    generalProgressBar = document.getElementById('general-progress');
    generalTimeDisplay = document.getElementById('general-time-display');

    // Çalma Listesi Yönetimi elementleri
    availableSongsList = document.getElementById('available-songs-list');
    currentGeneralPlaylistList = document.getElementById('current-general-playlist-list');
    clearGeneralPlaylistButton = document.getElementById('clear-general-playlist-button');

    console.log('✅ DOM elementleri yüklendi');
    console.log('availableSongsList:', availableSongsList);
    console.log('djList:', djList);
    console.log('activityLogList:', activityLogList);
}

// DOM yüklendiğinde
document.addEventListener('DOMContentLoaded', () => {
    console.log('🚀 DOM yüklendi');
    loadDOMElements();
    setupEventListeners();
    
    // Hemen test et
    console.log('🧪 Test: DOM elementleri kontrol ediliyor...');
    console.log('adminPanel:', adminPanel);
    console.log('availableSongsList:', availableSongsList);
    console.log('djList:', djList);
    console.log('activityLogList:', activityLogList);
    
    // Admin paneli açıldığında otomatik veri yükleme
    setTimeout(() => {
        console.log('🔄 Admin paneli için otomatik veri yükleme başlatılıyor...');
        console.log('adminPanel.style.display:', adminPanel ? adminPanel.style.display : 'adminPanel null');
        
        if (adminPanel && adminPanel.style.display !== 'none') {
            console.log('✅ Admin paneli görünür, veri yükleme başlatılıyor...');
            loadAdminData();
        } else {
            console.log('❌ Admin paneli görünür değil, manuel olarak veri yükleme deneniyor...');
            // Manuel olarak veri yüklemeyi dene
            loadAvailableSongs();
            loadDjsAndActivities();
        }
    }, 1000);
});

// Event listener'ları ayarla
function setupEventListeners() {
    // Giriş işlemi
    if (loginButton && adminPasswordInput) {
        loginButton.onclick = handleLogin;
        adminPasswordInput.onkeypress = (e) => {
            if (e.key === 'Enter') {
                handleLogin();
            }
        };
    }

    // DJ ekleme
    if (addDjButton) {
        addDjButton.onclick = handleAddDj;
    }

    // Çalma listesi temizleme
    if (clearGeneralPlaylistButton) {
        clearGeneralPlaylistButton.onclick = clearAdminPlaylist;
    }

    // Arama fonksiyonları
    setupSearchFunctionality();
    setupAdminPlaylistControls();
}

// Giriş işlemi
async function handleLogin() {
    const password = adminPasswordInput.value;
    console.log('🔐 Giriş denemesi başlatıldı');
    
    try {
        const response = await fetch('/admin-login', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ password })
        });
        
        const data = await response.json();
        console.log('📡 Sunucu yanıtı:', data);

        if (data.success) {
            loginMessage.textContent = data.message;
            loginMessage.classList.remove('error');
            loginMessage.classList.add('success');
            
            setTimeout(() => {
                loginContainer.style.display = 'none';
                adminPanel.style.display = 'block';
                console.log('✅ Admin paneli gösterildi');
                loadAdminData();
            }, 1000);
        } else {
            loginMessage.textContent = data.message;
            loginMessage.classList.remove('success');
            loginMessage.classList.add('error');
        }
    } catch (error) {
        console.error('❌ Giriş hatası:', error);
        loginMessage.textContent = 'Bağlantı hatası: ' + error.message;
        loginMessage.classList.remove('success');
        loginMessage.classList.add('error');
    }
}

// Admin verilerini yükle
function loadAdminData() {
    console.log('📊 Admin verileri yükleniyor...');
    
    // Socket bağlantısını kontrol et
    if (!socket.connected) {
        console.log('⏳ Socket bağlantısı bekleniyor...');
        socket.once('connect', () => {
            console.log('✅ Socket bağlantısı kuruldu, veriler yükleniyor...');
            loadAdminData();
        });
        return;
    }
    
    // DOM elementlerini kontrol et
    if (!availableSongsList || !djList || !activityLogList) {
        console.log('⏳ DOM elementleri bekleniyor...');
        setTimeout(loadAdminData, 500);
        return;
    }
    
    console.log('✅ Tüm hazırlıklar tamamlandı, veriler yükleniyor...');
    
    // 1. Mevcut şarkıları yükle (HTTP ile)
    loadAvailableSongs();
    
    // 2. DJ'leri ve aktiviteleri yükle (Socket ile)
    loadDjsAndActivities();
    
    // 3. Radyo durumunu yükle (Socket ile)
    loadRadioStatus();
    
    // 4. Kontrolleri ayarla
    setupGeneralChannelControls();
    setupAdminAudioControls();
}

// Mevcut şarkıları yükle (HTTP endpoint kullanarak)
function loadAvailableSongs() {
    console.log('🎵 Mevcut şarkılar yükleniyor...');
    console.log('🔍 availableSongsList elementi:', availableSongsList);
    
    if (!availableSongsList) {
        console.error('❌ availableSongsList elementi bulunamadı!');
        return;
    }
    
    console.log('📡 HTTP isteği gönderiliyor: /get-music-files?type=general');
    
    fetch('/get-music-files?type=general')
        .then(response => {
            console.log('📡 HTTP yanıtı alındı, status:', response.status);
            return response.json();
        })
        .then(data => {
            console.log('📡 HTTP ile şarkılar alındı:', data);
            if (data.success && data.files) {
                allAvailableSongs = data.files.map(file => file.name);
                console.log('✅ Şarkılar güncellendi:', allAvailableSongs);
                console.log('🎨 renderAvailableSongs çağrılıyor...');
                renderAvailableSongs();
            } else {
                console.error('❌ HTTP ile şarkılar alınamadı:', data);
                // Fallback: Socket ile dene
                socket.emit('get_available_songs', (songs) => {
                    console.log('📡 Socket ile şarkılar alındı:', songs);
                    allAvailableSongs = songs || [];
                    renderAvailableSongs();
                });
            }
        })
        .catch(error => {
            console.error('❌ HTTP hatası:', error);
            // Fallback: Socket ile dene
            socket.emit('get_available_songs', (songs) => {
                console.log('📡 Socket ile şarkılar alındı:', songs);
                allAvailableSongs = songs || [];
                renderAvailableSongs();
            });
        });
}

// DJ'leri ve aktiviteleri yükle
function loadDjsAndActivities() {
    console.log('👥 DJ\'ler ve aktiviteler yükleniyor...');
    
    socket.emit('get_all_djs_and_activities', (data) => {
        console.log('📡 DJ ve aktivite verileri alındı:', data);
        if (data && data.success) {
            renderDjList(data.djs || []);
            renderActivityLog(data.activities || []);
        } else {
            console.error('❌ DJ ve aktivite bilgileri alınamadı:', data ? data.message : 'Veri alınamadı');
            renderDjList([]);
            renderActivityLog([]);
        }
    });
}

// Radyo durumunu yükle
function loadRadioStatus() {
    console.log('📻 Radyo durumu yükleniyor...');
    
    socket.emit('get_radio_status_admin', (status) => {
        console.log('📡 Radyo durumu alındı:', status);
        updateAdminRadioStatus(status);
        if (status && status.generalChannel && status.generalChannel.playlist) {
            currentGeneralPlaylistData = status.generalChannel.playlist;
            renderCurrentGeneralPlaylist();
        }
    });
}

// Şarkıları render et
function renderAvailableSongs(searchTerm = '') {
    console.log('🎨 Şarkılar render ediliyor, searchTerm:', searchTerm);
    console.log('📊 allAvailableSongs:', allAvailableSongs);
    console.log('🔍 availableSongsList elementi:', availableSongsList);
    
    if (!availableSongsList) {
        console.error('❌ availableSongsList elementi bulunamadı');
        return;
    }
    
    console.log('🧹 availableSongsList.innerHTML temizleniyor...');
    availableSongsList.innerHTML = '';
    
    // Eğer henüz şarkılar yüklenmemişse
    if (allAvailableSongs === undefined || allAvailableSongs === null || allAvailableSongs.length === 0) {
        console.log('⏳ Şarkılar henüz yüklenmemiş veya boş, yeniden yükleniyor...');
        availableSongsList.innerHTML = '<li>Şarkılar yükleniyor...</li>';
        // Şarkıları yeniden yükle
        loadAvailableSongs();
        return;
    }
    
    console.log('🎵 Şarkılar render ediliyor, toplam:', allAvailableSongs.length);
    console.log('🔍 Arama terimi:', searchTerm);
    console.log('📋 Tüm şarkılar:', allAvailableSongs);
    
    const filteredSongs = searchTerm 
        ? allAvailableSongs.filter(song => {
            const songLower = song.toLowerCase();
            const searchLower = searchTerm.toLowerCase();
            const includes = songLower.includes(searchLower);
            console.log(`🔍 "${song}" içinde "${searchTerm}" aranıyor: ${includes}`);
            return includes;
        })
        : allAvailableSongs;
        
    console.log('✅ Filtrelenmiş şarkılar:', filteredSongs);
    
    if (filteredSongs.length === 0) {
        console.log('🔍 Arama sonucu bulunamadı');
        availableSongsList.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
        return;
    }
    
    console.log('🔨 DOM elementleri oluşturuluyor...');
    
    filteredSongs.forEach((song, index) => {
        console.log(`🔨 Şarkı ${index + 1} oluşturuluyor:`, song);
        const li = document.createElement('li');
        li.textContent = song;
        li.draggable = true;
        li.dataset.song = song;
        
        const addButton = document.createElement('button');
        addButton.textContent = 'Ekle';
        addButton.classList.add('add-remove-button');
        addButton.addEventListener('click', () => addToAdminPlaylist(song));        
        li.appendChild(addButton);
        availableSongsList.appendChild(li);
        console.log(`✅ Şarkı ${index + 1} DOM'a eklendi:`, song);
    });
    console.log('✅ Şarkılar başarıyla render edildi');
    console.log('📊 Son DOM durumu:', availableSongsList.innerHTML);
}

// DJ listesini render et
function renderDjList(djs) {
    console.log('👥 DJ listesi render ediliyor:', djs);
    
    if (!djList) {
        console.error('❌ djList elementi bulunamadı');
        return;
    }
    
    djList.innerHTML = '';
    
    // Eğer djs undefined ise yükleniyor mesajı göster
    if (djs === undefined || djs === null) {
        console.log('⏳ DJ\'ler henüz yüklenmemiş');
        djList.innerHTML = '<li>DJ\'ler yükleniyor...</li>';
        return;
    }
    
    if (djs.length === 0) {
        console.log('📭 DJ listesi boş');
        djList.innerHTML = '<li>Henüz DJ eklenmedi.</li>';
    } else {
        console.log('✅ DJ\'ler render ediliyor, toplam:', djs.length);
        djs.forEach(dj => {
            const li = document.createElement('li');
            li.textContent = dj.username;
            const removeButton = document.createElement('button');
            removeButton.textContent = 'Sil';
            removeButton.classList.add('add-remove-button', 'remove');
            removeButton.addEventListener('click', () => {
                if (confirm(`${dj.username} adlı DJ'i silmek istediğinize emin misiniz?`)) {
                    socket.emit('remove_dj', dj.username, (response) => {
                        if (response.success) {
                            addDjMessage.textContent = response.message;
                            addDjMessage.classList.remove('error');
                            addDjMessage.classList.add('success');
                            loadDjsAndActivities(); // Listeleri güncelle
                        } else {
                            addDjMessage.textContent = response.message;
                            addDjMessage.classList.remove('success');
                            addDjMessage.classList.add('error');
                        }
                    });
                }
            });
            li.appendChild(removeButton);
            djList.appendChild(li);
        });
        console.log('✅ DJ\'ler başarıyla render edildi');
    }
}

// Aktivite logunu render et
function renderActivityLog(activities) {
    console.log('📝 Aktivite logu render ediliyor:', activities);
    
    if (!activityLogList) {
        console.error('❌ activityLogList elementi bulunamadı');
        return;
    }
    
    activityLogList.innerHTML = '';
    
    // Eğer activities undefined ise yükleniyor mesajı göster
    if (activities === undefined || activities === null) {
        console.log('⏳ Aktiviteler henüz yüklenmemiş');
        activityLogList.innerHTML = '<li>Aktiviteler yükleniyor...</li>';
        return;
    }
    
    if (activities.length === 0) {
        console.log('📭 Aktivite listesi boş');
        activityLogList.innerHTML = '<li>Henüz bir aktivite yok.</li>';
    } else {
        console.log('✅ Aktiviteler render ediliyor, toplam:', activities.length);
        activities.forEach(activity => {
            const li = document.createElement('li');
            const date = new Date(activity.timestamp).toLocaleString();
            li.textContent = `${date} - DJ ${activity.djUsername}: ${activity.action}`;
            activityLogList.appendChild(li);
        });
        console.log('✅ Aktiviteler başarıyla render edildi');
    }
}

// Ana kanal çalma listesini render et
function renderCurrentGeneralPlaylist(searchTerm = '') {
    console.log('📋 Ana kanal çalma listesi render ediliyor, searchTerm:', searchTerm);
    
    if (!currentGeneralPlaylistList) {
        console.error('❌ currentGeneralPlaylistList elementi bulunamadı');
        return;
    }
    
    currentGeneralPlaylistList.innerHTML = '';
    
    if (currentGeneralPlaylistData.length === 0) {
        console.log('📭 Çalma listesi boş');
        currentGeneralPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    } else {
        console.log('✅ Çalma listesi render ediliyor, toplam:', currentGeneralPlaylistData.length);
        const filteredSongs = searchTerm 
            ? currentGeneralPlaylistData.filter(song => 
                song.toLowerCase().includes(searchTerm.toLowerCase()))
            : currentGeneralPlaylistData;
            
        if (filteredSongs.length === 0) {
            console.log('🔍 Arama sonucu bulunamadı');
            currentGeneralPlaylistList.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
            return;
        }
        
        // renderCurrentGeneralPlaylist() fonksiyonunda
        filteredSongs.forEach(song => {
            const li = document.createElement('li');
            li.innerHTML = `${song} <button onclick="removeFromAdminPlaylist(this)" style="margin-left: 10px; color: red;">❌</button>`;
            li.draggable = true;
            li.dataset.song = song;
            currentGeneralPlaylistList.appendChild(li);
        });
        
        setupDragAndDrop();
        console.log('✅ Çalma listesi başarıyla render edildi');
    }
}


// DJ ekleme işlemi
function handleAddDj() {
    console.log('👤 DJ ekleme işlemi başlatıldı');
    const username = newDjUsernameInput.value.trim();
    const password = newDjPasswordInput.value.trim();

    if (!username || !password) {
        addDjMessage.textContent = 'Kullanıcı adı ve parola boş bırakılamaz.';
        addDjMessage.classList.remove('success');
        addDjMessage.classList.add('error');
        return;
    }

    socket.emit('add_dj', { username, password }, (response) => {
        if (response.success) {
            addDjMessage.textContent = response.message;
            addDjMessage.classList.remove('error');
            addDjMessage.classList.add('success');
            newDjUsernameInput.value = '';
            newDjPasswordInput.value = '';
            loadDjsAndActivities(); // Listeleri güncelle
        } else {
            addDjMessage.textContent = response.message;
            addDjMessage.classList.remove('success');
            addDjMessage.classList.add('error');
        }
    });
}


// Arama fonksiyonlarını ayarla
function setupSearchFunctionality() {
    console.log('🔍 Admin arama fonksiyonları ayarlanıyor...');

    // Basit arama fonksiyonu - chat'in verdiği script
    function setupSimpleSearch(inputId, listId) {
        const searchInput = document.getElementById(inputId);
        const songList = document.getElementById(listId);
        
        if (searchInput && songList) {
            console.log(`✅ Arama ayarlanıyor: ${inputId} -> ${listId}`);
            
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
            
            console.log(`✅ Arama fonksiyonu ayarlandı: ${inputId}`);
        } else {
            console.error(`❌ Element bulunamadı: ${inputId} veya ${listId}`);
        }
    }

    // Chat'in verdiği basit script - doğrudan uygulama
    const searchInput = document.getElementById('available-songs-search');
    const songList = document.getElementById('available-songs-list');
    
    if (searchInput && songList) {
        console.log('✅ Admin arama elementleri bulundu');
        
        searchInput.addEventListener('input', function() {
            const searchTerm = this.value.toLowerCase();
            const songs = songList.querySelectorAll('li');
            
            console.log(`🔍 Admin arama terimi: "${searchTerm}", Bulunan şarkı sayısı: ${songs.length}`);
            
            songs.forEach(song => {
                const songText = song.textContent.toLowerCase();
                const shouldShow = songText.includes(searchTerm);
                song.style.display = shouldShow ? '' : 'none';
                
                if (shouldShow) {
                    console.log(`✅ Gösterilen admin şarkısı: "${song.textContent}"`);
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
                console.log('🔄 Admin arama temizlendi');
            }
        });
        
        console.log('✅ Admin arama fonksiyonu ayarlandı');
    } else {
        console.error('❌ Admin arama elementleri bulunamadı');
        console.log('Aranan elementler:', {
            searchInput: searchInput,
            songList: songList
        });
    }
    
    // Çalma listesi arama fonksiyonu
    const playlistSearch = document.getElementById('playlist-search');
    const playlistList = document.getElementById('current-general-playlist-list');
    
    if (playlistSearch && playlistList) {
        console.log('✅ Admin çalma listesi arama elementleri bulundu');
        
        playlistSearch.addEventListener('input', function() {
            const searchTerm = this.value.toLowerCase();
            const songs = playlistList.querySelectorAll('li');
            
            console.log(`🔍 Admin çalma listesi arama terimi: "${searchTerm}", Bulunan şarkı sayısı: ${songs.length}`);
            
            songs.forEach(song => {
                const songText = song.textContent.toLowerCase();
                const shouldShow = songText.includes(searchTerm);
                song.style.display = shouldShow ? '' : 'none';
                
                if (shouldShow) {
                    console.log(`✅ Gösterilen admin çalma listesi şarkısı: "${song.textContent}"`);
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
                console.log('🔄 Admin çalma listesi arama temizlendi');
            }
        });
        
        console.log('✅ Admin çalma listesi arama fonksiyonu ayarlandı');
    } else {
        console.error('❌ Admin çalma listesi arama elementleri bulunamadı');
        console.log('Aranan elementler:', {
            playlistSearch: playlistSearch,
            playlistList: playlistList
        });
    }

    console.log('✅ Admin arama fonksiyonları ayarlandı');
    
    // Ses efektleri butonlarını ayarla
    setupSoundEffectButtons();
}

// Ses efektleri butonlarını ayarla
function setupSoundEffectButtons() {
    const soundEffectButtons = document.querySelectorAll('.sound-effect-btn');
    
    soundEffectButtons.forEach(button => {
        button.addEventListener('click', function() {
            const effect = this.getAttribute('data-effect');
            console.log(`🎵 Ses efekti çalınıyor: ${effect}`);
            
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
    
    console.log('✅ Ses efektleri butonları ayarlandı');
}

// Sürükle-bırak özelliğini ayarla
function setupDragAndDrop() {
    const sortableList = document.querySelector('.sortable');
    if (!sortableList) return;
    
    let draggedElement = null;
    let draggedIndex = -1;
    
    sortableList.addEventListener('dragstart', (e) => {
        if (e.target.tagName === 'LI' && e.target.dataset.song) {
            draggedElement = e.target;
            draggedIndex = Array.from(sortableList.children).indexOf(e.target);
            e.target.classList.add('dragging');
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/html', e.target.outerHTML);
        }
    });
    
    sortableList.addEventListener('dragend', (e) => {
        if (e.target.classList.contains('dragging')) {
            e.target.classList.remove('dragging');
        }
    });
    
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
    
    sortableList.addEventListener('drop', (e) => {
        e.preventDefault();
        
        const targetLi = e.target.closest('li');
        if (targetLi && draggedElement && draggedElement.dataset.song) {
            const targetIndex = Array.from(sortableList.children).indexOf(targetLi);
            const songName = draggedElement.dataset.song;
            
            const songIndex = currentGeneralPlaylistData.indexOf(songName);
            if (songIndex !== -1) {
                currentGeneralPlaylistData.splice(songIndex, 1);
                currentGeneralPlaylistData.splice(targetIndex, 0, songName);
                
                socket.emit('update_general_playlist', currentGeneralPlaylistData);
                renderCurrentGeneralPlaylist();
            }
        }
        
        sortableList.querySelectorAll('li').forEach(li => {
            li.classList.remove('drag-over');
        });
    });
    
    sortableList.addEventListener('dragleave', (e) => {
        const targetLi = e.target.closest('li');
        if (targetLi) {
            targetLi.classList.remove('drag-over');
        }
    });
}

// Ana kanal kontrol butonlarını ayarla
function setupGeneralChannelControls() {
    if (!playPauseGeneralButton) return;
    
    playPauseGeneralButton.addEventListener('click', () => {
        if (isGeneralPlaying) {
            socket.emit('pause_channel', 'general');
        } else {
            socket.emit('resume_channel', 'general');
        }
    });
    
    if (generalProgressBar) {
        generalProgressBar.addEventListener('input', (e) => {
            const seekPercentage = e.target.value / 100;
            const seekSeconds = Math.floor(seekPercentage * currentGeneralDuration);
            socket.emit('seek_channel', { channelId: 'general', seekToSeconds: seekSeconds });
        });
    }
    
    if (skipGeneralButton) {
        skipGeneralButton.addEventListener('click', () => {
            socket.emit('skip_general_song', { channelId: 'general' });
        });
    }
}

// Admin ses çalma kontrollerini ayarla - DJ paneli gibi
// Admin ses çalma kontrollerini ayarla - DJ paneli gibi
function setupAdminAudioControls() {
    const volumeSlider = document.getElementById('admin-volume-slider');
    const volumeDisplay = document.getElementById('admin-volume-display');
    const channelSelect = document.getElementById('admin-channel-select');
    const progressBar = document.getElementById('admin-progress-bar');
    const currentTimeSpan = document.getElementById('admin-current-time');
    const totalTimeSpan = document.getElementById('admin-total-time');
    const statusIndicator = document.getElementById('admin-status-indicator');
    
    // Hibrit audio player setup'ını çağır
    setupHybridAdminAudioPlayer();
    
    // Ses seviyesi kontrolü
    if (volumeSlider) {
        volumeSlider.addEventListener('input', (e) => {
            const volume = e.target.value / 100;
            if (isAdminStreamMode && adminStreamPlayer) {
                adminStreamPlayer.volume = volume;
            } else if (adminAudioPlayer) {
                adminAudioPlayer.volume = volume;
            }
            if (volumeDisplay) volumeDisplay.textContent = `${e.target.value}%`;
        });
    }
    
    // Kanal seçici
    if (channelSelect) {
        channelSelect.addEventListener('change', (e) => {
            changeAdminChannel(e.target.value);
        });
    }
}

// Dosya tabanlı audio player (fallback)
function setupFileBasedAudioPlayer() {
    console.log(' Admin paneli dosya tabanlı sisteme geçiliyor...');
    
    adminAudioPlayer = new Audio();
    adminAudioPlayer.volume = 1.0;
    
    // Audio player event listeners - DJ paneli gibi
    adminAudioPlayer.addEventListener('timeupdate', () => {
        if (!adminAudioPlayer.paused) {
            adminCurrentPosition = adminAudioPlayer.currentTime;
            updateAdminTimeDisplay();
            updateAdminProgressBar();
        }
    });
    
    adminAudioPlayer.addEventListener('ended', () => {
        adminIsPlaying = false;
        const statusDot = document.getElementById('admin-status-indicator')?.querySelector('.status-dot');
        const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
        if (statusDot) statusDot.className = 'status-dot';
        if (statusText) statusText.textContent = 'Şarkı bitti';
    });
    
    // Başlangıç durumu
    const statusDot = document.getElementById('admin-status-indicator')?.querySelector('.status-dot');
    const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
    if (statusDot) statusDot.className = 'status-dot connected';
    if (statusText) statusText.textContent = 'Hazır';
}

// Sunucu zamanını senkronize et
function syncAdminServerTime(serverTime) {
    const clientTime = Date.now();
    serverTimeOffset = serverTime - clientTime;
    lastServerTime = serverTime;
    console.log(`Admin Senkronizasyon: Sunucu zamanı ${serverTime}, Offset ${serverTimeOffset}ms`);
}

// Senkronize şarkı pozisyonu hesapla
function getAdminSyncedPosition(songStartTime, serverTime) {
    if (!songStartTime || !serverTime) return 0;
    
    const currentTime = Date.now() + serverTimeOffset;
    const elapsed = currentTime - songStartTime;
    const position = Math.floor(elapsed / 1000);
    
    return Math.max(0, Math.min(position, currentGeneralDuration));
}

// Admin zaman gösterimini güncelle - DJ paneli gibi
function updateAdminTimeDisplay() {
    const currentTimeSpan = document.getElementById('admin-current-time');
    const totalTimeSpan = document.getElementById('admin-total-time');
    
    if (currentTimeSpan && totalTimeSpan) {
        const currentMinutes = Math.floor(adminCurrentPosition / 60);
        const currentSeconds = Math.floor(adminCurrentPosition % 60);
        const totalMinutes = Math.floor(adminTotalDuration / 60);
        const totalSeconds = Math.floor(adminTotalDuration % 60);
        
        currentTimeSpan.textContent = 
            `${String(currentMinutes).padStart(2, '0')}:${String(currentSeconds).padStart(2, '0')}`;
        totalTimeSpan.textContent = 
            `${String(totalMinutes).padStart(2, '0')}:${String(totalSeconds).padStart(2, '0')}`;
    }
}

// Admin progress bar'ını güncelle - DJ paneli gibi
function updateAdminProgressBar() {
    const progressBar = document.getElementById('admin-progress-bar');
    
    if (progressBar && adminTotalDuration > 0) {
        const progress = (adminCurrentPosition / adminTotalDuration) * 100;
        progressBar.value = progress;
    }
}

// Radyo durumu güncellemeleri
function updateAdminRadioStatus(status) {
    if (!status) return;
    
    // Ana Kanal Durumu
    if (status.generalChannel && generalCurrentSongSpan) {
        if (status.generalChannel.isPlaying && status.generalChannel.currentSong) {
            generalCurrentSongSpan.textContent = status.generalChannel.currentSong;
            isGeneralPlaying = true;
            if (playPauseGeneralButton) playPauseGeneralButton.textContent = '⏸️ Duraklat';
        } else {
            generalCurrentSongSpan.textContent = 'Radyo Kapalı / Çalma listesi boş';
            isGeneralPlaying = false;
            if (playPauseGeneralButton) playPauseGeneralButton.textContent = '▶️ Çal';
        }
    }

    // DJ Kanalları Durumu
    if (djChannelStatusesDiv) {
        djChannelStatusesDiv.innerHTML = '';
        for (const djUsername in status.djChannels) {
            if (djUsername === 'general') continue;

            const channelStatus = status.djChannels[djUsername];
            const p = document.createElement('p');
            p.innerHTML = `<strong>${djUsername}'ın Kanalı:</strong> ${channelStatus.isPlaying ? channelStatus.currentSong : 'Kapalı / Boş'} (Dinleyici: ${channelStatus.listeners || 0})`;
            djChannelStatusesDiv.appendChild(p);
        }
    }
}

// Admin için play_song event'i (senkronize)
socket.on('play_song', (data) => {
    console.log('🎵 Admin paneli play_song event alındı:', data);
    
    if (data.channelId === 'general') {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncAdminServerTime(data.serverTime);
        }
        
        // Gerçek süreyi kullan
        currentGeneralDuration = data.estimatedDuration || 0;
        currentGeneralPosition = getAdminSyncedPosition(data.songStartTime, data.serverTime);
        
        console.log('🎵 Admin paneli audio player durumu:', {
            adminAudioPlayer: !!adminAudioPlayer,
            songUrl: data.songUrl,
            songName: data.songName,
            currentPosition: currentGeneralPosition,
            duration: currentGeneralDuration
        });
        
        // Admin audio player'ını güncelle
        if (adminAudioPlayer) {
            console.log('🎵 Admin paneli audio player güncelleniyor:', data.songUrl);
            
            // DJ paneli gibi load() çağır
            if (adminAudioPlayer.src !== data.songUrl) {
                adminAudioPlayer.src = data.songUrl;
                adminAudioPlayer.load();
            }
            
            adminAudioPlayer.currentTime = currentGeneralPosition;
            
            // DJ paneli gibi canplay event listener kullan
            adminAudioPlayer.addEventListener('canplay', function onCanPlay() {
                adminAudioPlayer.removeEventListener('canplay', onCanPlay);
                adminAudioPlayer.play().then(() => {
                    adminIsPlaying = true;
                    isGeneralPlaying = true;
                    
                    // Status güncelle
                    const statusDot = document.getElementById('admin-status-indicator')?.querySelector('.status-dot');
                    const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
                    if (statusDot) statusDot.className = 'status-dot playing';
                    if (statusText) statusText.textContent = 'Çalıyor';
                    
                    console.log('✅ Admin paneli audio player başlatıldı:', data.songName);
                }).catch(error => {
                    console.error('❌ Admin paneli audio player hatası:', error);
                    
                    // Kullanıcı etkileşimi gerekiyorsa, buton göster
                    const startAudioBtn = document.getElementById('admin-start-audio-btn');
                    const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
                    
                    console.log('🎵 Admin paneli ses başlat butonu gösteriliyor');
                    
                    if (startAudioBtn) {
                        startAudioBtn.style.display = 'inline-block';
                        startAudioBtn.onclick = () => {
                            console.log('🎵 Admin paneli ses başlat butonuna tıklandı');
                            
                            // Audio player'ı yeniden yükle ve çal
                            adminAudioPlayer.load();
                            adminAudioPlayer.play().then(() => {
                                adminIsPlaying = true;
                                isGeneralPlaying = true;
                                statusText.textContent = 'Çalıyor';
                                startAudioBtn.style.display = 'none';
                                console.log('✅ Admin paneli ses başlatıldı:', data.songName);
                            }).catch(error => {
                                console.error('❌ Admin paneli ses başlatma hatası:', error);
                                statusText.textContent = 'Ses başlatılamadı';
                            });
                        };
                    }
                    
                    if (statusText) {
                        statusText.textContent = 'Ses için butona tıklayın';
                    }
                });
            }, { once: true });
            
            // Süre bilgisini güncelle
            adminAudioPlayer.addEventListener('loadedmetadata', function onLoadedMetadata() {
                adminAudioPlayer.removeEventListener('loadedmetadata', onLoadedMetadata);
                currentGeneralDuration = adminAudioPlayer.duration;
                updateGeneralTimeDisplay();
            }, { once: true });
        } else {
            console.error('❌ Admin paneli audio player bulunamadı!');
        }
        
        updateGeneralTimeDisplay();
        updateGeneralProgressBar();
        
        // Senkronizasyon timer'ını başlat
        if (adminSyncInterval) {
            clearInterval(adminSyncInterval);
        }
        adminSyncInterval = setInterval(() => {
            if (isGeneralPlaying && data.songStartTime) {
                currentGeneralPosition = getAdminSyncedPosition(data.songStartTime, data.serverTime);
                updateGeneralTimeDisplay();
                updateGeneralProgressBar();
            }
        }, 1000);
    }
});

// Admin için senkronize play_song event'i - DJ paneli gibi düzelt
socket.on('play_song_sync', (data) => {
    console.log('🎵 Admin paneli senkronize play_song event alındı:', data);
    
    if (data.channelId === 'general') {
        // Sunucu zamanını senkronize et
        if (data.serverTime) {
            syncAdminServerTime(data.serverTime);
        }
        
        // Gerçek süreyi kullan
        currentGeneralDuration = data.estimatedDuration || 0;
        
        console.log('🎵 Admin paneli audio player durumu:', {
            adminAudioPlayer: !!adminAudioPlayer,
            songUrl: data.songUrl,
            songName: data.songName,
            startDelay: data.startDelay
        });
        
        // Admin audio player'ını güncelle
        if (adminAudioPlayer) {
            console.log('🎵 Admin paneli audio player güncelleniyor:', data.songUrl);
            
            // Eğer aynı şarkı çalıyorsa, audio player'ı değiştirme
            if (adminAudioPlayer.src === data.songUrl && !adminAudioPlayer.paused) {
                console.log('🎵 Admin paneli aynı şarkı çalıyor, audio player değiştirilmiyor');
                return;
            }
            
            // DJ paneli gibi load() çağır
            if (adminAudioPlayer.src !== data.songUrl) {
                adminAudioPlayer.src = data.songUrl;
                adminAudioPlayer.load();
            }
            
            // Başlangıç gecikmesini hesapla
            const now = Date.now();
            const timeUntilStart = data.songStartTime - now;
            
            console.log(`⏰ Admin paneli şarkı ${timeUntilStart}ms sonra başlayacak`);
            
            // DJ paneli gibi canplay event listener kullan
            adminAudioPlayer.addEventListener('canplay', function onCanPlay() {
                adminAudioPlayer.removeEventListener('canplay', onCanPlay);
                
                // Planlanan zamanda başlat
                setTimeout(() => {
                    adminAudioPlayer.play().then(() => {
                        adminIsPlaying = true;
                        isGeneralPlaying = true;
                        
                        // Status güncelle
                        const statusDot = document.getElementById('admin-status-indicator')?.querySelector('.status-dot');
                        const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
                        if (statusDot) statusDot.className = 'status-dot playing';
                        if (statusText) statusText.textContent = 'Çalıyor (Senkronize)';
                        
                        console.log('✅ Admin paneli audio player senkronize başlatıldı:', data.songName);
                    }).catch(error => {
                        console.error('❌ Admin paneli audio player hatası:', error);
                        
                        // Kullanıcı etkileşimi gerekiyorsa, buton göster
                        const startAudioBtn = document.getElementById('admin-start-audio-btn');
                        const statusText = document.getElementById('admin-status-indicator')?.querySelector('.status-text');
                        
                        console.log('🎵 Admin paneli ses başlat butonu gösteriliyor');
                        
                        if (startAudioBtn) {
                            startAudioBtn.style.display = 'inline-block';
                            startAudioBtn.onclick = () => {
                                console.log('🎵 Admin paneli ses başlat butonuna tıklandı');
                                
                                // Audio player'ı yeniden yükle ve çal
                                adminAudioPlayer.load();
                                adminAudioPlayer.play().then(() => {
                                    adminIsPlaying = true;
                                    isGeneralPlaying = true;
                                    statusText.textContent = 'Çalıyor (Manuel)';
                                    startAudioBtn.style.display = 'none';
                                    console.log('✅ Admin paneli ses başlatıldı:', data.songName);
                                }).catch(error => {
                                    console.error('❌ Admin paneli ses başlatma hatası:', error);
                                    statusText.textContent = 'Ses başlatılamadı';
                                });
                            };
                        }
                        
                        if (statusText) {
                            statusText.textContent = 'Ses için butona tıklayın';
                        }
                    });
                }, Math.max(0, timeUntilStart));
            }, { once: true });
            
            // Süre bilgisini güncelle
            adminAudioPlayer.addEventListener('loadedmetadata', function onLoadedMetadata() {
                adminAudioPlayer.removeEventListener('loadedmetadata', onLoadedMetadata);
                currentGeneralDuration = adminAudioPlayer.duration;
                updateGeneralTimeDisplay();
            }, { once: true });
        } else {
            console.error('❌ Admin paneli audio player bulunamadı!');
        }
        
        updateGeneralTimeDisplay();
        updateGeneralProgressBar();
    }
});

// Server'dan gelen progress güncellemesi (Admin) - SADECE PROGRESS BAR İÇİN
socket.on('sync_progress', (data) => {
    if (data.channelId === 'general') {
        // Sadece progress bar'ı güncelle, audio player'ı bozma
        currentGeneralPosition = data.currentPosition;
        currentGeneralDuration = data.totalDuration;
        
        updateGeneralTimeDisplay();
        updateGeneralProgressBar();
        
        // Audio player'ı sadece çok büyük fark varsa düzelt (5 saniyeden fazla)
        if (adminAudioPlayer && !adminAudioPlayer.paused) {
            const timeDiff = Math.abs(adminAudioPlayer.currentTime - data.currentPosition);
            if (timeDiff > 5) {
                console.log(`🔄 Admin audio player pozisyonu düzeltiliyor: ${adminAudioPlayer.currentTime}s -> ${data.currentPosition}s`);
                adminAudioPlayer.currentTime = data.currentPosition;
            }
        }
    }
});

// Socket event'leri ekle - Stream durumu güncellemeleri
socket.on('channel_paused', (data) => {
    if (data.channelId === 'general') {
        console.log('⏸️ Admin paneli: Kanal duraklatıldı');
        isGeneralPlaying = false;
        if (adminStreamPlayer) {
            adminStreamPlayer.pause();
        }
    }
});

socket.on('channel_resumed', (data) => {
    if (data.channelId === 'general') {
        console.log('▶️ Admin paneli: Kanal devam ediyor');
        isGeneralPlaying = true;
        if (adminStreamPlayer) {
            adminStreamPlayer.play().catch(error => {
                console.error('❌ Admin stream devam ettirme hatası:', error);
            });
        }
    }
});

socket.on('radio_status_update', (statuses) => {
    if (statuses.generalChannel) {
        const status = statuses.generalChannel;
        isGeneralPlaying = status.isPlaying;
        
        // Stream durumunu güncelle
        if (adminStreamPlayer) {
            if (status.isPlaying) {
                adminStreamPlayer.play().catch(error => {
                    console.error('❌ Admin stream başlatma hatası:', error);
                });
            } else {
                adminStreamPlayer.pause();
            }
        }
    }
});

// Dosya yükleme işlemleri
const musicFileInput = document.getElementById('music-file');
const uploadTargetSelect = document.getElementById('upload-target');
const uploadButton = document.getElementById('upload-button');
const uploadMessage = document.getElementById('upload-message');

if (uploadButton) {
    uploadButton.addEventListener('click', async () => {
        const files = musicFileInput.files;
        const target = uploadTargetSelect.value;
        
        if (files.length === 0) {
            uploadMessage.textContent = 'Lütfen dosya seçin';
            uploadMessage.classList.add('error');
            return;
        }
        
        uploadMessage.textContent = 'Dosyalar yükleniyor...';
        uploadMessage.classList.remove('error');
        uploadMessage.classList.add('success');
        
        const formData = new FormData();
        for (let file of files) {
            formData.append('musicFiles', file);
        }
        formData.append('target', target);
        
        try {
            const response = await fetch('/upload-music', {
                method: 'POST',
                body: formData
            });
            
            const result = await response.json();
            
            if (result.success) {
                uploadMessage.textContent = `${files.length} dosya başarıyla yüklendi`;
                uploadMessage.classList.add('success');
                
                // Şarkı listelerini yenile
                loadAvailableSongs();
                
                // Dosya input'unu temizle
                musicFileInput.value = '';
            } else {
                uploadMessage.textContent = result.message;
                uploadMessage.classList.add('error');
            }
        } catch (error) {
            uploadMessage.textContent = 'Yükleme hatası: ' + error.message;
            uploadMessage.classList.add('error');
        }
    });
}

// Mikrofon kontrolü için event listener'lar
const micToggleBtn = document.getElementById('mic-toggle-btn');
const micStatus = document.getElementById('mic-status');
const micVolumeSlider = document.getElementById('mic-volume-slider');
const micVolumeDisplay = document.getElementById('mic-volume-display');

// Mikrofon açma/kapama
if (micToggleBtn) {
    micToggleBtn.addEventListener('click', async () => {
        if (!isMicActive) {
            await startMicrophone();
        } else {
            stopMicrophone();
        }
    });
}

// Mikrofon ses seviyesi kontrolü
if (micVolumeSlider) {
    micVolumeSlider.addEventListener('input', (e) => {
        const volume = e.target.value / 100;
        micVolumeDisplay.textContent = `${e.target.value}%`;
        
        if (micGainNode) {
            micGainNode.gain.value = volume;
        }
    });
}

// Konuşma sırasında şarkı sesi kontrolü
const talkMusicVolumeSlider = document.getElementById('talk-music-volume-slider');
const talkMusicVolumeDisplay = document.getElementById('talk-music-volume-display');

if (talkMusicVolumeSlider) {
    talkMusicVolumeSlider.addEventListener('input', (e) => {
        talkMusicVolume = e.target.value / 100;
        talkMusicVolumeDisplay.textContent = `${e.target.value}%`;
        
        // Eğer mikrofon aktifse, şarkı sesini hemen güncelle
        if (isMicActive && adminAudioPlayer) {
            adminAudioPlayer.volume = talkMusicVolume;
        }
    });
}

// Mikrofonu başlat
async function startMicrophone() {
    try {
        // Mikrofon izni iste
        micStream = await navigator.mediaDevices.getUserMedia({ 
            audio: {
                echoCancellation: true,
                noiseSuppression: true,
                autoGainControl: true
            } 
        });
        
        // Audio context oluştur
        micAudioContext = new (window.AudioContext || window.webkitAudioContext)();
        const source = micAudioContext.createMediaStreamSource(micStream);
        
        // Gain node oluştur (ses seviyesi kontrolü için)
        micGainNode = micAudioContext.createGain();
        micGainNode.gain.value = micVolumeSlider ? micVolumeSlider.value / 100 : 1.0; // Default volume
        
        // Mikrofonu bağla
        source.connect(micGainNode);
        micGainNode.connect(micAudioContext.destination);
        
        // Şarkı sesini kıs
        if (adminAudioPlayer) {
            originalMusicVolume = adminAudioPlayer.volume;
            adminAudioPlayer.volume = talkMusicVolume; // Ayarlanan konuşma sesi seviyesini kullan
        }
        
        // Sunucuya mikrofon durumunu bildir
        socket.emit('admin_mic_status', { active: true });
        
        // Mikrofon sesini sunucuya gönder
        const processor = micAudioContext.createScriptProcessor(4096, 1, 1);
        processor.onaudioprocess = (event) => {
            const inputData = event.inputBuffer.getChannelData(0);
            // Audio data'yı sunucuya gönder
            socket.emit('admin_mic_audio', inputData);
        };
        
        source.connect(processor);
        processor.connect(micAudioContext.destination);
        
        // UI'yi güncelle
        isMicActive = true;
        if (micToggleBtn) {
            micToggleBtn.textContent = '🔇 Mikrofonu Kapat';
            micToggleBtn.classList.add('active');
        }
        if (micStatus) {
            micStatus.textContent = 'Açık';
            micStatus.classList.add('active');
        }
        console.log('✅ Mikrofon başlatıldı');
        
    } catch (error) {
        console.error('❌ Mikrofon başlatılamadı:', error);
        alert('Mikrofon erişimi reddedildi veya mikrofon bulunamadı.');
    }
}

// Mikrofonu durdur
function stopMicrophone() {
    if (micStream) {
        micStream.getTracks().forEach(track => track.stop());
        micStream = null;
    }
    
    if (micAudioContext) {
        micAudioContext.close();
        micAudioContext = null;
        micGainNode = null;
    }
    
    // Şarkı sesini geri yükselt
    if (adminAudioPlayer) {
        adminAudioPlayer.volume = originalMusicVolume;
    }
    
    // Sunucuya mikrofon durumunu bildir
    socket.emit('admin_mic_status', { active: false });
    
    // UI'yi güncelle
    isMicActive = false;
    if (micToggleBtn) {
        micToggleBtn.textContent = '🎤 Mikrofonu Aç';
        micToggleBtn.classList.remove('active');
    }
    if (micStatus) {
        micStatus.textContent = 'Kapalı';
        micStatus.classList.remove('active');
    }
    console.log('✅ Mikrofon durduruldu');
}

// Sayfa kapatılırken mikrofonu temizle
window.addEventListener('beforeunload', () => {
    if (isMicActive) {
        stopMicrophone();
    }
});

// Ses Efektleri Sistemi
async function loadSoundEffects() {
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
        
        for (let [key, effect] of Object.entries(soundEffects)) {
            try {
                const response = await fetch(effect.file);
                const arrayBuffer = await response.arrayBuffer();
                const audioBuffer = await audioContext.decodeAudioData(arrayBuffer);
                soundBuffers[key] = audioBuffer;
                console.log(`✅ Ses efekti yüklendi: ${effect.name}`);
            } catch (error) {
                console.warn(`⚠️ Ses efekti yüklenemedi: ${effect.name}`, error);
            }
        }
    } catch (error) {
        console.error('❌ AudioContext oluşturulamadı:', error);
    }
}

// Ses efekti çal
function playSoundEffect(effectKey) {
    if (!audioContext || !soundBuffers[effectKey]) {
        console.warn(`⚠️ Ses efekti bulunamadı: ${effectKey}`);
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
        console.log(`🎵 Ses efekti çalınıyor: ${soundEffects[effectKey].name}`);
        
        // Socket.IO ile diğer kullanıcılara bildir
        if (socket) {
            socket.emit('play_sound_effect', {
                effect: effectKey,
                timestamp: Date.now()
            });
        }
    } catch (error) {
        console.error('❌ Ses efekti çalınamadı:', error);
    }
}

// Ses efektleri UI'sını oluştur
function createSoundEffectsUI() {
    const adminPanel = document.getElementById('admin-panel');
    if (!adminPanel) return;
    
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
    
    // Admin panelinin sonuna ekle
    adminPanel.appendChild(soundEffectsSection);
    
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

// Admin'in çalma listesine şarkı ekleme - DJ paneli gibi
function addToAdminPlaylist(songName) {
    console.log('➕ Admin çalma listesine şarkı ekleniyor:', songName);
    
    const currentList = Array.from(currentGeneralPlaylistList.children).map(li => li.textContent.replace(' ❌', ''));
    if (!currentList.includes(songName)) {
        const li = document.createElement('li');
        li.innerHTML = `${songName} <button onclick="removeFromAdminPlaylist(this)" style="margin-left: 10px; color: red;">❌</button>`;
        currentGeneralPlaylistList.appendChild(li);
        adminSavePlaylistButton.style.display = 'inline';
        
        // Global değişkeni güncelle
        currentGeneralPlaylistData.push(songName);
        console.log('✅ Admin global çalma listesi güncellendi:', currentGeneralPlaylistData);
    } else {
        console.log('⚠️ Şarkı zaten çalma listesinde:', songName);
    }
}

// Admin'in çalma listesinden şarkı çıkarma - DJ paneli gibi
function removeFromAdminPlaylist(button) {
    const songName = button.parentElement.textContent.replace(' ❌', '');
    console.log('➖ Admin çalma listesinden şarkı çıkarılıyor:', songName);
    
    button.parentElement.remove();
    
    // Global değişkeni güncelle
    const index = currentGeneralPlaylistData.indexOf(songName);
    if (index > -1) {
        currentGeneralPlaylistData.splice(index, 1);
        console.log('✅ Admin global çalma listesi güncellendi:', currentGeneralPlaylistData);
    }
    
    if (currentGeneralPlaylistList.children.length === 0) {
        currentGeneralPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    }
    adminSavePlaylistButton.style.display = 'inline';
}

// Admin'in çalma listesini kaydetme - DJ paneli gibi
function saveAdminPlaylist() {
    const playlist = Array.from(currentGeneralPlaylistList.children)
        .map(li => li.textContent.replace(' ❌', ''))
        .filter(song => song !== 'Çalma listesi boş.');
    
    socket.emit('update_general_playlist', playlist);
    adminSavePlaylistButton.style.display = 'none';
    alert('Çalma listeniz güncellendi!');
}

// Admin çalma listesini temizleme - DJ paneli gibi
function clearAdminPlaylist() {
    currentGeneralPlaylistList.innerHTML = '<li>Çalma listesi boş.</li>';
    adminSavePlaylistButton.style.display = 'inline';
}

// Admin çalma listesi event listener'larını ayarla - DJ paneli gibi
function setupAdminPlaylistControls() {
    const clearButton = document.getElementById('clear-general-playlist-button');
    const saveButton = document.getElementById('save-general-playlist-button');
    
    if (clearButton) {
        clearButton.addEventListener('click', () => {
            clearAdminPlaylist();
        });
    }
    
    if (saveButton) {
        adminSavePlaylistButton = saveButton; // Global değişkene ata
        saveButton.addEventListener('click', () => {
            saveAdminPlaylist();
        });
    }
}

// Mevcut şarkıları güncelle (Admin paneli için) - DJ paneli gibi
function updateAvailableSongsAdmin(songs, searchTerm = '') {
    console.log('🎨 Admin şarkıları render ediliyor, searchTerm:', searchTerm);
    
    if (!availableSongsList) {
        console.error('❌ availableSongsList elementi bulunamadı');
        return;
    }
    
    availableSongsList.innerHTML = '';
    
    const songsToUse = songs || allAvailableSongs;
    
    if (!songsToUse || songsToUse.length === 0) {
        availableSongsList.innerHTML = '<li>Şarkılar yükleniyor...</li>';
        return;
    }
    
    const filteredSongs = searchTerm 
        ? songsToUse.filter(song => song.toLowerCase().includes(searchTerm.toLowerCase()))
        : songsToUse;
        
    if (filteredSongs.length === 0) {
        availableSongsList.innerHTML = '<li>Arama sonucu bulunamadı.</li>';
        return;
    }
    
    filteredSongs.forEach((song, index) => {
        const li = document.createElement('li');
        li.draggable = true;
        li.dataset.song = song;
        li.innerHTML = `
            ${song}
            <button onclick="addToAdminPlaylist('${song}')" style="margin-left: 10px;">Listeme Ekle</button>
        `;
        availableSongsList.appendChild(li);
    });
}

console.log('🚀 Admin.js yüklendi ve hazır!');