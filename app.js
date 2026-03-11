// app.js

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt'); // Parola şifreleme için
const Datastore = require('nedb-promises');
const multer = require('multer');
const mm = require('music-metadata'); // Gerçek şarkı süresi için

const app = express();
const server = http.createServer(app);
const io = socketIo(server);

const PORT = process.env.PORT || 8080;
const MUSIC_DIR = path.join(__dirname, 'muziklerim');
const ADMIN_PASSWORD = 'admin-sifresi'; // Admin paneli için basit parola

// Şarkı süresi cache'i (performans için)
const songDurationCache = new Map();
// Otomatik geçiş timer'ları
const autoNextTimers = new Map();
// Sunucu zamanı senkronizasyonu
let serverStartTime = Date.now();

// Merkezi senkronizasyon için değişkenler
let channelStartTimes = new Map(); // Her kanal için başlangıç zamanı
let channelSyncIntervals = new Map(); // Her kanal için senkronizasyon timer'ı


const usersDB = Datastore.create({ filename: 'users.db', autoload: true });
const playlistsDB = Datastore.create({ filename: 'playlists.db', autoload: true });
const activityLogDB = Datastore.create({ filename: 'activity_log.db', autoload: true });

// 'muziklerim' klasörünün varlığını kontrol et ve gerekirse oluştur
if (!fs.existsSync(MUSIC_DIR)) {
    console.warn(`Uyarı: Müzik klasörü bulunamadı: ${MUSIC_DIR}. Lütfen bu klasörü oluşturun ve içine şarkılarınızı yerleştirin.`);
    // ! Warn terminalde uyarı mesajı yazdırmak için kullanılır.
    fs.mkdirSync(MUSIC_DIR); // ! Klasör yok mesajı aldığı için klasörü kendi oluşturur.
}

// Statik dosyaları sunma (public klasöründeki HTML, CSS, JS)
// ! public klasörünü ve müziklerim klasörünü doğrudan erililebilir yapar.
app.use(express.static(path.join(__dirname, 'public')));
app.use('/muziklerim', express.static(MUSIC_DIR));

// Middleware: Body parser
app.use(express.json()); // ! Json formatında gelen veriyi çözer.
app.use(express.urlencoded({ extended: true })); // ! Form verileri çözer. İçeriği işler.

// Multer konfigürasyonu - dosya yükleme için
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, MUSIC_DIR);
    },
    filename: function (req, file, cb) {
        // Dosya adını koru, sadece özel karakterleri temizle
        const cleanName = file.originalname.replace(/[^a-zA-Z0-9.-]/g, '_');
        cb(null, cleanName);
    }
});

const upload = multer({ 
    storage: storage,
    fileFilter: function (req, file, cb) {
        // Sadece müzik dosyalarını kabul et
        const allowedTypes = ['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/m4a'];
        if (allowedTypes.includes(file.mimetype)) {
            cb(null, true);
        } else {
            cb(new Error('Sadece müzik dosyaları kabul edilir'), false);
        }
    },
    limits: {
        fileSize: 50 * 1024 * 1024 // 50MB limit
    }
});

// --- Radyo Durumu ve Kanallar ---
// Ana Kanal (General Channel) için durum
let generalChannel = {
    playlist: [], // ! Lİstesi
    currentSongIndex: 0, // ! Liste sırası
    isPlaying: false, // ! Çalıp çalmama durumu
    currentSong: null, // ! Şarkı bilgisi
    listeners: 0 // ! Dinleyici sayısı
};

// DJ Kanalları için durum (key: djUsername, value: { playlist, currentSongIndex, isPlaying, currentSong, listeners })
let djChannels = {};

let availableSongs = []; // Müzik klasöründeki tüm şarkılar

// Sunucu başlatıldığında ve DJ eklendiğinde/silindiğinde çağrılır
async function loadDjPlaylists() {
    djChannels = {}; // Mevcut kanalları temizle
    
    // Ana kanal dinleyici sayısını sıfırla
    generalChannel.listeners = 0;

    // usersDB.findAsync yerine usersDB.find kullanıldı
    const djs = await usersDB.find({ role: 'dj' }); // ! Sistemde rolü dj olanları bulur.
    for (const dj of djs) { // ! DJ ler tek tek dolaşılır ve çalma listeleri belirlenir.
        // playlistsDB.findOneAsync yerine playlistsDB.findOne kullanıldı
        const savedPlaylist = await playlistsDB.findOne({ username: dj.username }); // Veritabanındaki alan adı 'username' olmalı
        djChannels[dj.username] = {
            playlist: savedPlaylist ? savedPlaylist.playlist : [], // ! Liste varsa kaydeder yoksa boş liste olur.
            currentSongIndex: 0,
            isPlaying: false,
            currentSong: null,
            listeners: 0 // Dinleyici sayısını sıfırla
        };
        // DJ kanallarının çalmasını başlat (eğer liste varsa)
        if (djChannels[dj.username].playlist.length > 0) { // ! Eğer dj in listesinde şarkılar varsa DJ in kanalını başlat.
            startPlayingWithSync(dj.username); // DJ kanalı için başlat
        }
    }
    // Ana kanal için çalmayı başlat (eğer liste varsa)
    if (generalChannel.playlist.length > 0) { // ! Listede şarkı varsa ana kanal için başlat.
        startPlayingWithSync('general'); // Ana kanal için başlat
    }
    io.emit('available_channels', getAvailableChannels()); // Kanalları tüm dinleyicilere duyur
}

function getAvailableChannels() {
    const channels = [{ name: 'Ana Kanal', id: 'general' }];
    for (const username in djChannels) {
        channels.push({ name: `${username}'ın Kanalı`, id: username });
    }
    return channels;
}


// Müzik klasöründeki şarkıları oku
function loadAvailableSongs() {
    return new Promise((resolve, reject) => {
        fs.readdir(MUSIC_DIR, (err, files) => {
            if (err) {
                console.error('Müzik klasörü okunamadı:', err);
                availableSongs = [];
                resolve([]);
                return;
            }
            availableSongs = files.filter(file => {
                const ext = path.extname(file).toLowerCase();
                return ['.mp3', '.wav', '.ogg', '.aac', '.flac'].includes(ext); // FLAC desteği eklendi
            }).sort();
            console.log('Mevcut şarkılar yüklendi:', availableSongs);
            resolve(availableSongs);
        });
    });
}

// Otomatik şarkı geçişi için timer ayarlama
function setupAutoNextTimer(channelId, songFileName) {
    // Önceki timer'ı temizle
    if (autoNextTimers.has(channelId)) {
        clearTimeout(autoNextTimers.get(channelId));
    }
    
    // Gerçek süreyi al
    getRealSongDuration(songFileName).then(duration => {
        if (duration > 0) {
            // Timer ayarla (süre - 1 saniye tolerans)
            const timer = setTimeout(() => {
                console.log(`[${channelId}] Otomatik şarkı geçişi: ${songFileName} bitti`);
                nextSong(channelId);
            }, (duration - 1) * 1000);
            
            autoNextTimers.set(channelId, timer);
            console.log(`[${channelId}] Otomatik geçiş timer'ı ayarlandı: ${duration}s`);
        }
    }).catch(error => {
        console.error(`[${channelId}] Timer ayarlama hatası:`, error);
    });
}

// Sonraki şarkıya geç
function nextSong(channelId) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    
    if (!channel || channel.playlist.length === 0) {
        console.log(`[${channelId}] Geçiş yapılamıyor: kanal veya çalma listesi yok`);
        return;
    }
    
    // Timer'ı temizle
    if (autoNextTimers.has(channelId)) {
        clearTimeout(autoNextTimers.get(channelId));
        autoNextTimers.delete(channelId);
    }
    
    // Sonraki şarkıya geç
    channel.currentSongIndex = (channel.currentSongIndex + 1) % channel.playlist.length;
    startPlayingWithSync(channelId);
    
    console.log(`[${channelId}] Sonraki şarkıya geçildi: ${channel.currentSongIndex + 1}/${channel.playlist.length}`);
}

// Şarkıyı çalmaya başla veya sonraki şarkıya geç
// channelId: 'general' veya bir DJ kullanıcı adı
async function startPlaying(channelId) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    
    console.log(`[${channelId}] Şarkı başlatma isteği alındı`);
    console.log(`[${channelId}] Kanal durumu:`, channel);

    if (!channel) {
        console.error(`Kanal bulunamadı: ${channelId}`);
        return;
    }

    if (channel.playlist.length === 0) {
        console.log(`[${channelId}] Çalma listesi boş, şarkı çalınmıyor.`);
        channel.isPlaying = false;
        channel.currentSong = null;
        io.to(channelId).emit('radio_status', { isPlaying: false, message: 'Çalma listesi boş.' });
        io.emit('radio_status_update', getChannelStatuses());
        return;
    }

    if (channel.currentSongIndex >= channel.playlist.length) {
        channel.currentSongIndex = 0; // Başa dön
    }

    const songFileName = channel.playlist[channel.currentSongIndex];
    const songPath = `/muziklerim/${songFileName}`;

    // Gerçek süreyi al
    const realDuration = await getRealSongDuration(songFileName);

    channel.isPlaying = true;
    channel.currentSong = songFileName;
    channel.songStartTime = Date.now();
    channel.currentSongDuration = realDuration;
    console.log(`[${channelId}] Şu an çalan şarkı: ${songFileName} (${realDuration}s)`);

    // Otomatik geçiş timer'ını ayarla
    setupAutoNextTimer(channelId, songFileName);

    // İstemcilere şarkı ve durumu gönder (sadece o kanaldaki kullanıcılara)
    io.to(channelId).emit('play_song', {
        songName: songFileName,
        songUrl: songPath,
        playlist: channel.playlist, // Çalma listesini de gönder
        channelId: channelId,
        songStartTime: channel.songStartTime,
        currentPosition: 0,
        estimatedDuration: realDuration,
        serverTime: Date.now() // Senkronizasyon için sunucu zamanı
    });
    
    // Tüm dinleyicilere genel radyo durumu güncellemesi (hangi kanalın ne çaldığını gösterir)
    io.emit('radio_status_update', getChannelStatuses());
}

// Merkezi şarkı başlatma sistemi
async function startPlayingWithSync(channelId) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    
    console.log(`[${channelId}] Merkezi şarkı başlatma isteği alındı`);
    console.log(`[${channelId}] Kanal durumu:`, channel);

    if (!channel) {
        console.error(`Kanal bulunamadı: ${channelId}`);
        return;
    }

    if (channel.playlist.length === 0) {
        console.log(`[${channelId}] Çalma listesi boş, şarkı çalınmıyor.`);
        channel.isPlaying = false;
        channel.currentSong = null;
        io.to(channelId).emit('radio_status', { isPlaying: false, message: 'Çalma listesi boş.' });
        io.emit('radio_status_update', getChannelStatuses());
        return;
    }

    if (channel.currentSongIndex >= channel.playlist.length) {
        channel.currentSongIndex = 0; // Başa dön
    }

    const songFileName = channel.playlist[channel.currentSongIndex];
    const songPath = `/muziklerim/${songFileName}`;

    // Gerçek süreyi al
    const realDuration = await getRealSongDuration(songFileName);

    // Merkezi başlangıç zamanını ayarla (3 saniye sonra)
    const startDelay = 3000; // 3 saniye
    const serverTime = Date.now();
    const scheduledStartTime = serverTime + startDelay;
    
    channel.isPlaying = true;
    channel.currentSong = songFileName;
    channel.songStartTime = scheduledStartTime; // Planlanan başlangıç zamanı
    channel.currentSongDuration = realDuration;
    
    console.log(`[${channelId}] Şu an çalan şarkı: ${songFileName} (${realDuration}s)`);
    console.log(`[${channelId}] Planlanan başlangıç: ${new Date(scheduledStartTime).toLocaleTimeString()}`);

    // Otomatik geçiş timer'ını ayarla
    setupAutoNextTimer(channelId, songFileName);

    // Tüm client'lara başlatma komutu gönder
    io.to(channelId).emit('play_song_sync', {
        songName: songFileName,
        songUrl: songPath,
        playlist: channel.playlist,
        channelId: channelId,
        songStartTime: scheduledStartTime,
        serverTime: serverTime,
        estimatedDuration: realDuration,
        startDelay: startDelay
    });
    
    // Tüm dinleyicilere genel radyo durumu güncellemesi
    io.emit('radio_status_update', getChannelStatuses());
    
    // Merkezi senkronizasyon timer'ını başlat
    if (channelSyncIntervals.has(channelId)) {
        clearInterval(channelSyncIntervals.get(channelId));
    }
    
    const syncInterval = setInterval(() => {
        const currentTime = Date.now();
        const elapsed = (currentTime - scheduledStartTime) / 1000;
        
        if (elapsed >= 0 && elapsed <= realDuration) {
            // Progress bar güncellemesi için event gönder
            io.to(channelId).emit('sync_progress', {
                channelId: channelId,
                currentPosition: elapsed,
                totalDuration: realDuration,
                serverTime: currentTime
            });
        } else if (elapsed > realDuration) {
            // Şarkı bitti, sonraki şarkıya geç
            clearInterval(syncInterval);
            channelSyncIntervals.delete(channelId);
            nextSong(channelId);
        }
    }, 1000);
    
    channelSyncIntervals.set(channelId, syncInterval);
}

function getChannelStatuses() {
    const statuses = {};
    statuses['general'] = {
        isPlaying: generalChannel.isPlaying,
        currentSong: generalChannel.currentSong,
        listeners: generalChannel.listeners
    };
    for (const djUsername in djChannels) {
        statuses[djUsername] = {
            isPlaying: djChannels[djUsername].isPlaying,
            currentSong: djChannels[djUsername].currentSong,
            listeners: djChannels[djUsername].listeners
        };
    }
    return statuses;
}

// --- HTTP Rotaları ---

// Admin paneli sayfası
app.get('/admin', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

// DJ giriş sayfası
app.get('/dj-login', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dj-login.html'));
});

// DJ paneli sayfası (erişim kontrolü daha sonra Socket.IO ile yapılacak)
app.get('/dj-panel', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'dj-panel.html'));
});

// Stream endpoint'i ekle
app.get('/stream/:channel', (req, res) => {
    const channel = req.params.channel;
    
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    
    // Audio stream headers
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.setHeader('Connection', 'keep-alive');
    
    console.log(`Stream başlatıldı: ${channel} kanalı`);
    
    // Şu an çalan şarkıyı al
    let currentSong = null;
    if (channel === 'general') {
        if (generalChannel && generalChannel.currentSong) {
            currentSong = generalChannel.currentSong;
        }
    } else if (channel === 'dj') {
        // DJ kanallarından birini seç
        const djUsernames = Object.keys(djChannels);
        if (djUsernames.length > 0) {
            const firstDj = djChannels[djUsernames[0]];
            if (firstDj && firstDj.currentSong) {
                currentSong = firstDj.currentSong;
            }
        }
    }
    
    if (currentSong) {
        const songPath = path.join(__dirname, 'muziklerim', currentSong);
        
        if (fs.existsSync(songPath)) {
            const fileStream = fs.createReadStream(songPath);
            fileStream.pipe(res);
            
            fileStream.on('error', (err) => {
                console.error('Stream hatası:', err);
                res.end();
            });
            
            fileStream.on('end', () => {
                console.log('Stream tamamlandı');
                res.end();
            });
        } else {
            console.error('Şarkı dosyası bulunamadı:', songPath);
            res.status(404).send('Şarkı bulunamadı');
        }
    } else {
        res.status(404).send('Kanal bulunamadı veya şarkı çalmıyor');
    }
});

// Admin girişi için POST endpoint'i
app.post('/admin-login', async (req, res) => {
    const { password } = req.body;
    if (password === ADMIN_PASSWORD) {
        res.json({ success: true, message: 'Giriş başarılı!' });
    } else {
        res.status(401).json({ success: false, message: 'Yanlış parola!' });
    }
});

// DJ girişi için POST endpoint'i
app.post('/dj-login-submit', async (req, res) => {
    const { username, password } = req.body;

    try {
        // usersDB.findOneAsync yerine usersDB.findOne kullanıldı
        const user = await usersDB.findOne({ username: username, role: 'dj' });

        if (!user) {
            return res.status(401).json({ success: false, message: 'Kullanıcı adı veya parola hatalı.' });
        }

        // user.passwordHash yerine user.password kullanıldı (DJ eklerken bu isimle kaydediliyor)
        const passwordMatch = await bcrypt.compare(password, user.passwordHash);

        if (passwordMatch) {
            res.json({ success: true, message: 'Giriş başarılı!', username: user.username });
        } else {
            res.status(401).json({ success: false, message: 'Kullanıcı adı veya parola hatalı.' });
        }
    } catch (error) {
        console.error('DJ giriş hatası:', error);
        res.status(500).json({ success: false, message: 'Sunucu hatası.' });
    }
});

// --- Socket.IO Bağlantısı ---

// --- Şarkı Kontrolü İçin Yeni Fonksiyonlar ---

// Şarkı pozisyonu takibi için (senkronize)
function getSongPosition(channelId) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    if (!channel || !channel.isPlaying || !channel.songStartTime) {
        return 0;
    }
    
    // Duraklatma durumunu kontrol et
    if (channel.pausedAt) {
        const pausedElapsed = channel.pausedAt - channel.songStartTime;
        const position = Math.floor(pausedElapsed / 1000);
        return Math.min(position, channel.currentSongDuration || 0);
    }
    
    const elapsed = Date.now() - channel.songStartTime;
    const position = Math.floor(elapsed / 1000); // Saniye cinsinden
    
    // Şarkı süresini aşmamak için kontrol
    const maxDuration = channel.currentSongDuration || 0;
    const finalPosition = Math.min(position, maxDuration);
    
    // Debug: Senkronizasyon kontrolü
    if (channel.currentSong && (position % 10 === 0)) { // Her 10 saniyede bir log
        console.log(`[${channelId}] Senkronizasyon: ${finalPosition}s/${maxDuration}s - ${channel.currentSong}`);
    }
    
    return finalPosition;
}

// Gerçek şarkı süresi alma fonksiyonu (basitleştirilmiş)
async function getRealSongDuration(songFileName) {
    if (!songFileName) {
        console.warn('getRealSongDuration: songFileName null veya undefined');
        return 180; // Varsayılan 3 dakika
    }
    
    // Cache'den kontrol et
    if (songDurationCache.has(songFileName)) {
        return songDurationCache.get(songFileName);
    }
    
    try {
        const filePath = path.join(MUSIC_DIR, songFileName);
        
        // Dosyanın varlığını kontrol et
        if (!fs.existsSync(filePath)) {
            console.warn(`Dosya bulunamadı: ${filePath}`);
            return 180;
        }
        
        // Sadece music-metadata kullan (FFmpeg olmadan)
        const metadata = await mm.parseFile(filePath);
        const duration = metadata.format.duration;
        
        if (duration && duration > 0) {
            // Cache'e kaydet
            songDurationCache.set(songFileName, duration);
            console.log(`✅ Gerçek süre alındı: ${songFileName} - ${duration}s`);
            return duration;
        } else {
            console.warn(`Süre bilgisi bulunamadı: ${songFileName}`);
            return 180;
        }
    } catch (error) {
        console.error(`Metadata okuma hatası (${songFileName}):`, error.message);
        return 180;
    }
}

// Gerçek süre alma fonksiyonu (senkron versiyon)
function getEstimatedDuration(songFileName) {
    if (!songFileName) {
        console.warn('getEstimatedDuration: songFileName null veya undefined');
        return 180;
    }
    
    // Cache'den kontrol et
    if (songDurationCache.has(songFileName)) {
        return songDurationCache.get(songFileName);
    }
    
    // Cache'de yoksa varsayılan değer döndür
    return 180;
}

// Şarkı kontrolü fonksiyonları
function pauseChannel(channelId) {
    console.log(`pauseChannel çağrıldı: ${channelId}`);
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    if (channel) {
        console.log(`Kanal bulundu, duraklatılıyor: ${channelId}`);
        channel.isPlaying = false;
        channel.pausedAt = Date.now();
        
        // Otomatik geçiş timer'ını duraklat
        if (autoNextTimers.has(channelId)) {
            clearTimeout(autoNextTimers.get(channelId));
            autoNextTimers.delete(channelId);
        }
        
        io.emit('channel_paused', { 
            channelId,
            serverTime: Date.now() // Senkronizasyon için
        });
        io.emit('radio_status_update', getChannelStatuses());
        console.log(`channel_paused eventi gönderildi: ${channelId}`);
    } else {
        console.log(`Kanal bulunamadı: ${channelId}`);
    }
}

function resumeChannel(channelId) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    if (channel && channel.pausedAt) {
        channel.isPlaying = true;
        const pauseDuration = Date.now() - channel.pausedAt;
        channel.songStartTime += pauseDuration; // Başlangıç zamanını ayarla
        delete channel.pausedAt;
        
        // Otomatik geçiş timer'ını yeniden başlat
        if (channel.currentSong) {
            setupAutoNextTimer(channelId, channel.currentSong);
        }
        
        io.emit('channel_resumed', { 
            channelId,
            serverTime: Date.now() // Senkronizasyon için
        });
        io.emit('radio_status_update', getChannelStatuses());
    }
}

function seekChannel(channelId, seekToSeconds) {
    const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
    if (channel && channel.isPlaying) {
        // Mevcut pozisyonu al
        const currentPosition = getSongPosition(channelId);
        
        // Gerçek süreyi kullan
        const maxDuration = channel.currentSongDuration || getEstimatedDuration(channel.currentSong);
        const newPosition = Math.max(0, Math.min(seekToSeconds, maxDuration));
        
        // Şarkının başlangıç zamanını yeni pozisyona göre ayarla
        channel.songStartTime = Date.now() - (newPosition * 1000);
        
        // Otomatik geçiş timer'ını yeniden ayarla
        if (autoNextTimers.has(channelId)) {
            clearTimeout(autoNextTimers.get(channelId));
        }
        if (channel.currentSong) {
            setupAutoNextTimer(channelId, channel.currentSong);
        }
        
        console.log(`[${channelId}] Şarkı pozisyonu değiştirildi: ${currentPosition}s -> ${newPosition}s`);
        console.log(`[${channelId}] Yeni songStartTime: ${channel.songStartTime}`);
        
        io.to(channelId).emit('channel_seeked', { 
            channelId, 
            seekToSeconds: newPosition,
            currentPosition: newPosition,
            serverTime: Date.now() // Senkronizasyon için
        });
    } else {
        console.log(`[${channelId}] Sarma işlemi başarısız: kanal bulunamadı veya çalmıyor`);
    }
}

io.on('connection', (socket) => {
    console.log('Yeni bir kullanıcı bağlandı:', socket.id);

    // Socket'in daha önce bağlanıp bağlanmadığını kontrol et
    if (socket.handshake.auth && socket.handshake.auth.isReconnecting) {
        console.log('Kullanıcı yeniden bağlanıyor:', socket.id);
        return; // Yeniden bağlanan kullanıcılar için dinleyici sayısını artırma
    }

    // Her bağlanan kullanıcı varsayılan olarak ana kanala katılır
    socket.join('general');
    generalChannel.listeners++;
    console.log(`Ana kanal dinleyici sayısı: ${generalChannel.listeners}`);
    io.emit('radio_status_update', getChannelStatuses()); // Dinleyici sayısını güncelle

    // Yeni bağlanan istemciye şu anki ana kanal şarkısını ve durumu gönder
    if (generalChannel.playlist.length > 0) {
        const currentPosition = getSongPosition('general');
        const estimatedDuration = getEstimatedDuration(generalChannel.currentSong);
        socket.emit('play_song', {
            songName: generalChannel.currentSong,
            songUrl: `/muziklerim/${generalChannel.currentSong}`,
            playlist: generalChannel.playlist,
            channelId: 'general',
            songStartTime: generalChannel.songStartTime,
            currentPosition: currentPosition,
            estimatedDuration: estimatedDuration
        });
    } else {
        socket.emit('radio_status', { isPlaying: false, message: 'Çalma listesi boş.' });
    }
    io.emit('available_channels', getAvailableChannels()); // Yeni bağlananlara mevcut kanalları gönder

    // Mevcut kanalları isteme olayı
    socket.on('get_available_channels', (callback) => {
        callback(getAvailableChannels());
    });

    // --- Dinleyici İşlevleri ---
    socket.on('join_channel', (channelId) => {
        console.log(`Kullanıcı ${socket.id} kanal değiştirme isteği: ${channelId}`);
        
        // Önceki kanallardan çık
        const previousChannels = Object.keys(socket.rooms).filter(room => room !== socket.id);
        previousChannels.forEach(room => {
            socket.leave(room);
            if (room === 'general') {
                generalChannel.listeners--;
                console.log(`Ana kanal dinleyici sayısı azaldı: ${generalChannel.listeners}`);
            } else if (djChannels[room]) {
                djChannels[room].listeners--;
                console.log(`${room} kanalı dinleyici sayısı azaldı: ${djChannels[room].listeners}`);
            }
        });

        // Yeni kanala katıl
        socket.join(channelId);
        if (channelId === 'general') {
            generalChannel.listeners++;
            console.log(`Ana kanal dinleyici sayısı arttı: ${generalChannel.listeners}`);
        } else if (djChannels[channelId]) {
            djChannels[channelId].listeners++;
            console.log(`${channelId} kanalı dinleyici sayısı arttı: ${djChannels[channelId].listeners}`);
        }
        console.log(`Kullanıcı ${socket.id} kanala katıldı: ${channelId}`);
        io.emit('radio_status_update', getChannelStatuses()); // Dinleyici sayısını güncelle

        // Yeni kanalın güncel durumunu gönder
        const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
        if (channel && channel.playlist.length > 0) {
            const currentPosition = getSongPosition(channelId);
            const estimatedDuration = getEstimatedDuration(channel.currentSong);
            socket.emit('play_song', {
                songName: channel.currentSong,
                songUrl: `/muziklerim/${channel.currentSong}`,
                playlist: channel.playlist,
                channelId: channelId,
                songStartTime: channel.songStartTime,
                currentPosition: currentPosition,
                estimatedDuration: estimatedDuration
            });
        } else {
            socket.emit('radio_status', { isPlaying: false, message: 'Çalma listesi boş.' });
        }
    });

    // İstemci bir şarkının bittiğini bildirdiğinde (artık otomatik geçiş kullanıyoruz)
    socket.on('song_ended', (channelId) => {
        console.log(`[${channelId}] Şarkı bitti, istemci bildirdi. Otomatik geçiş zaten aktif.`);
        // Otomatik geçiş sistemi zaten aktif olduğu için bu event'i görmezden geliyoruz
        // Ancak istemci senkronizasyonu için pozisyon kontrolü yapıyoruz
        const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
        if (channel && channel.isPlaying) {
            const currentPosition = getSongPosition(channelId);
            const maxDuration = channel.currentSongDuration || 0;
            
            // Eğer şarkı gerçekten bittiyse, otomatik geçişi tetikle
            if (currentPosition >= maxDuration - 2) { // 2 saniye tolerans
                console.log(`[${channelId}] Şarkı gerçekten bitti, otomatik geçiş tetikleniyor.`);
                nextSong(channelId);
            }
        }
    });

    // --- Yeni Şarkı Kontrolü Olayları ---
    
    // Şarkıyı duraklat (sadece admin ve DJ'ler)
    socket.on('pause_channel', (channelId) => {
        // Admin kontrolü - sadece admin ve DJ'ler bu işlemi yapabilir
        const isAdmin = socket.handshake.auth && socket.handshake.auth.isAdmin;
        const isDj = socket.handshake.auth && socket.handshake.auth.djUsername === channelId;
        
        console.log(`Duraklatma isteği: ${socket.id} - ${channelId}, isAdmin: ${isAdmin}, isDj: ${isDj}`);
        
        // Döngüyü engellemek için aynı isteğin tekrar gönderilmesini engelle
        const requestKey = `${socket.id}-${channelId}-pause`;
        if (socket.lastPauseRequest === requestKey) {
            console.log(`Aynı duraklatma isteği tekrar gönderildi, engellendi: ${requestKey}`);
            return;
        }
        
        socket.lastPauseRequest = requestKey;
        
        if (isAdmin || isDj) {
            pauseChannel(channelId);
        } else {
            console.log(`Yetkisiz duraklatma denemesi: ${socket.id} - ${channelId}`);
        }
        
        // 2 saniye sonra request key'i temizle
        setTimeout(() => {
            if (socket.lastPauseRequest === requestKey) {
                delete socket.lastPauseRequest;
            }
        }, 2000);
    });

    // Şarkıyı devam ettir (sadece admin ve DJ'ler)
    socket.on('resume_channel', (channelId) => {
        // Admin kontrolü - sadece admin ve DJ'ler bu işlemi yapabilir
        const isAdmin = socket.handshake.auth && socket.handshake.auth.isAdmin;
        const isDj = socket.handshake.auth && socket.handshake.auth.djUsername === channelId;
        
        console.log(`Devam ettirme isteği: ${socket.id} - ${channelId}, isAdmin: ${isAdmin}, isDj: ${isDj}`);
        
        // Döngüyü engellemek için aynı isteğin tekrar gönderilmesini engelle
        const requestKey = `${socket.id}-${channelId}-resume`;
        if (socket.lastResumeRequest === requestKey) {
            console.log(`Aynı devam ettirme isteği tekrar gönderildi, engellendi: ${requestKey}`);
            return;
        }
        
        socket.lastResumeRequest = requestKey;
        
        if (isAdmin || isDj) {
            resumeChannel(channelId);
        } else {
            console.log(`Yetkisiz devam ettirme denemesi: ${socket.id} - ${channelId}`);
        }
        
        // 2 saniye sonra request key'i temizle
        setTimeout(() => {
            if (socket.lastResumeRequest === requestKey) {
                delete socket.lastResumeRequest;
            }
        }, 2000);
    });

    // Şarkıda ileri/geri sarma (sadece admin ve DJ'ler)
    socket.on('seek_channel', ({ channelId, seekToSeconds }) => {
        console.log(`Sarma isteği: ${socket.id} - ${channelId} - ${seekToSeconds}s`);
        
        // Admin kontrolü - sadece admin ve DJ'ler bu işlemi yapabilir
        const isAdmin = socket.handshake.auth && socket.handshake.auth.isAdmin;
        const isDj = socket.handshake.auth && socket.handshake.auth.djUsername === channelId;
        
        console.log(`Yetki kontrolü: isAdmin=${isAdmin}, isDj=${isDj}, auth=`, socket.handshake.auth);
        
        if (isAdmin || isDj) {
            console.log(`Sarma işlemi onaylandı: ${channelId} -> ${seekToSeconds}s`);
            seekChannel(channelId, seekToSeconds);
        } else {
            console.log(`Yetkisiz sarma denemesi: ${socket.id} - ${channelId}`);
        }
    });

    // Şarkı pozisyonu isteme (herkes erişebilir)
    socket.on('get_song_position', (channelId, callback) => {
        const position = getSongPosition(channelId);
        const channel = channelId === 'general' ? generalChannel : djChannels[channelId];
        const estimatedDuration = channel && channel.currentSong ? 
            getEstimatedDuration(channel.currentSong) : 0;
        
        callback({
            currentPosition: position,
            estimatedDuration: estimatedDuration,
            isPlaying: channel ? channel.isPlaying : false
        });
    });

    // Belirli bir kanalın durumunu alma (herkes erişebilir)
    socket.on('get_channel_status', ({ channelId }, callback) => {
        let channel;
        if (channelId === 'general') {
            channel = generalChannel;
        } else {
            channel = djChannels[channelId];
        }

        if (channel) {
            const currentPosition = getSongPosition(channelId);
            const estimatedDuration = getEstimatedDuration(channel.currentSong);
            const status = {
                channelId: channelId,
                isPlaying: channel.isPlaying,
                currentSong: channel.currentSong,
                listeners: channel.listeners || 0,
                currentPosition: currentPosition,
                estimatedDuration: estimatedDuration
            };
            
            // Callback varsa onu kullan, yoksa event gönder
            if (callback) {
                callback(status);
            } else {
                socket.emit('channel_status', status);
            }
        } else {
            const status = {
                channelId: channelId,
                isPlaying: false,
                currentSong: null,
                listeners: 0,
                currentPosition: 0,
                estimatedDuration: 0
            };
            
            // Callback varsa onu kullan, yoksa event gönder
            if (callback) {
                callback(status);
            } else {
                socket.emit('channel_status', status);
            }
        }
    });

    // Tüm kanalların detaylı durumunu alma (herkes erişebilir)
    socket.on('get_detailed_channel_statuses', (callback) => {
        const detailedStatuses = {};
        
        // Ana kanal durumu
        detailedStatuses['general'] = {
            isPlaying: generalChannel.isPlaying,
            currentSong: generalChannel.currentSong,
            listeners: generalChannel.listeners,
            currentPosition: getSongPosition('general'),
            estimatedDuration: generalChannel.currentSong ? 
                getEstimatedDuration(generalChannel.currentSong) : 0,
            playlist: generalChannel.playlist
        };
        
        // DJ kanalları durumu
        for (const djUsername in djChannels) {
            const channel = djChannels[djUsername];
            detailedStatuses[djUsername] = {
                isPlaying: channel.isPlaying,
                currentSong: channel.currentSong,
                listeners: channel.listeners,
                currentPosition: getSongPosition(djUsername),
                estimatedDuration: channel.currentSong ? 
                    getEstimatedDuration(channel.currentSong) : 0,
                playlist: channel.playlist
            };
        }
        
        callback(detailedStatuses);
    });

    // --- Admin Paneli İçin Socket.IO Olayları ---
    // Sadece admin yetkisine sahip soketler bu olayları dinleyebilmeli
    // Basit bir yetkilendirme: Admin paneline giren herkes admin olarak kabul ediliyor.
    // Daha gelişmiş sistemlerde token/session bazlı yetkilendirme yapılır.

    // Yeni DJ ekleme
    socket.on('add_dj', async ({ username, password }, callback) => {
        try {
            // Kullanıcı adının zaten var olup olmadığını kontrol et
            // findOneAsync yerine findOne kullanıldı
            const existingDj = await usersDB.findOne({ username: username });
    
            if (existingDj) {
                console.log(`DJ ekleme hatası: ${username} kullanıcı adı zaten mevcut.`);
                // Hata durumunda da listeyi güncellemeyi tetiklemek daha iyi bir kullanıcı deneyimi sağlar
                // findAsync yerine find kullanıldı
                const updatedDjs = await usersDB.find({ role: 'dj' });
                const updatedActivities = await activityLogDB.find({});
                io.emit('djs_and_activities_updated', { djs: updatedDjs, activities: updatedActivities });
                return callback({ success: false, message: 'Bu kullanıcı adı zaten mevcut!' });
            }
    
            const hashedPassword = await bcrypt.hash(password, 10); // Parolayı hashle
            await usersDB.insert({ username, passwordHash: hashedPassword, role: 'dj' });
            console.log(`Yeni DJ eklendi: ${username}`);
    
            // Yeni DJ için boş bir çalma listesi oluştur
            // insertAsync yerine insert kullanıldı
            await playlistsDB.insert({ username: username, playlist: [] }); // <-- Bu satır kritik. username alanı 'djUsername' yerine 'username' olmalı
            console.log(`DJ ${username} için boş çalma listesi oluşturuldu.`);
    
            // Admin paneline güncel listeyi göndermek için tetikleyici
            // Bu kısım önemlidir, DJ eklendikten sonra listeyi yeniden çekip göndermeli
            // findAsync yerine find kullanıldı
            const updatedDjs = await usersDB.find({ role: 'dj' });
            // findAsync yerine find kullanıldı
            const updatedActivities = await activityLogDB.find({});
            io.emit('djs_and_activities_updated', { djs: updatedDjs, activities: updatedActivities }); // Admin paneline bildir
    
            callback({ success: true, message: 'DJ başarıyla eklendi!' });
    
        } catch (error) {
            console.error('DJ ekleme hatası:', error);
            callback({ success: false, message: 'DJ eklenirken bir hata oluştu: ' + error.message });
        }
    });

    // DJ silme
    socket.on('remove_dj', async (username, callback) => {
        try {
            // removeAsync yerine remove kullanıldı
            await usersDB.remove({ username: username, role: 'dj' }, {});
            // removeAsync yerine remove kullanıldı
            await playlistsDB.remove({ username: username }, {}); // Çalma listesini de sil. 'djUsername' yerine 'username' olmalı
            // removeAsync yerine remove kullanıldı
            await activityLogDB.remove({ djUsername: username }, {}); // Aktivite loglarını da sil
            delete djChannels[username]; // Kanalı bellekten sil
            await loadDjPlaylists(); // Kanalları yeniden yükle (güncel listeyi al)
            callback({ success: true, message: 'DJ başarıyla silindi!' });
            io.emit('available_channels', getAvailableChannels()); // Dinleyicilere kanalın silindiğini duyur
            io.emit('radio_status_update', getChannelStatuses()); // Dinleyici sayısını güncelle
        } catch (error) {
            console.error('DJ silme hatası:', error);
            callback({ success: false, message: 'DJ silinirken bir hata oluştu.' });
        }
    });

    // Mevcut DJ'leri ve aktiviteleri alma
    socket.on('get_all_djs_and_activities', async (callback) => {
        try {
            // findAsync yerine find kullanıldı
            const djs = await usersDB.find({ role: 'dj' }); // <-- Burası DJ'leri çeker
            // findAsync yerine find kullanıldı
            const activities = await activityLogDB.find({}).sort({ timestamp: -1 }); // <-- Burası aktiviteleri çeker
    
            console.log('Sunucu: DJ\'ler başarıyla çekildi:', djs.map(d => d.username)); // LOG EKLEDİK
            console.log('Sunucu: Aktiviteler başarıyla çekildi:', activities.length); // LOG EKLEDİK
    
            callback({ success: true, djs: djs, activities: activities });
        } catch (error) {
            console.error('DJ ve aktivite bilgileri alınırken hata:', error);
            callback({ success: false, message: 'Bilgiler alınamadı: ' + error.message });
        }
    });

    // Admin paneli mevcut şarkıları istediğinde
    socket.on('get_available_songs', async (callback) => {
        console.log('get_available_songs eventi alındı, socket ID:', socket.id);
        try {
            console.log('loadAvailableSongs çağrılıyor...');
            const songs = await loadAvailableSongs();
            console.log('loadAvailableSongs sonucu:', songs);
            console.log('Şarkıların tipi:', typeof songs);
            console.log('Şarkıların uzunluğu:', songs ? songs.length : 'undefined');
            callback(songs);
            console.log('Callback çağrıldı, şarkılar gönderildi');
        } catch (error) {
            console.error('Mevcut şarkılar yüklenirken hata:', error);
            callback([]);
        }
    });

    // Admin paneli ana kanal çalma listesini güncellediğinde
    socket.on('update_general_playlist', async (newPlaylist) => { // async olarak işaretlendi
        console.log('Admin tarafından Ana Kanal çalma listesi güncellendi:', newPlaylist);
        generalChannel.playlist = newPlaylist;
        generalChannel.currentSongIndex = 0; // Çalma listesi güncellendiğinde başa sar
        
        // Veritabanına kaydet
        await playlistsDB.update({ username: 'general' }, { $set: { playlist: newPlaylist } }, { upsert: true });
        
        // Eğer çalma listesi boş değilse şarkıyı başlat
        if (newPlaylist && newPlaylist.length > 0) {
            console.log('Ana kanal için şarkı başlatılıyor...');
            startPlayingWithSync('general'); // Ana kanal için başlat
        } else {
            console.log('Ana kanal çalma listesi boş, şarkı başlatılmıyor.');
            generalChannel.isPlaying = false;
            generalChannel.currentSong = null;
            io.emit('radio_status_update', getChannelStatuses());
        }
        
        // Aktivite logunu kaydet
        await activityLogDB.insert({ djUsername: 'admin', action: 'Ana kanal çalma listesini güncelledi', timestamp: new Date(), playlist: newPlaylist });
    });

    // Admin panelinden ana kanal şarkı atlama isteği geldiğinde
    socket.on('skip_general_song', async () => { // async olarak işaretlendi
        console.log('Admin Ana Kanal şarkı atlama isteği gönderdi.');
        if (generalChannel.playlist.length > 0) {
            generalChannel.currentSongIndex = (generalChannel.currentSongIndex + 1) % generalChannel.playlist.length;
            startPlayingWithSync('general');
            // insertAsync yerine insert kullanıldı
            await activityLogDB.insert({ djUsername: 'admin', action: 'Ana kanal şarkısını atladı', timestamp: new Date(), currentSong: generalChannel.currentSong });
        }
    });

    // Admin paneli radyo durumunu istediğinde
    socket.on('get_radio_status_admin', (callback) => { // İsim karışıklığını önlemek için değiştirildi
        callback({
            generalChannel: {
                isPlaying: generalChannel.isPlaying,
                currentSong: generalChannel.currentSong,
                playlist: generalChannel.playlist
            },
            djChannels: djChannels,
            availableSongs: availableSongs
        });
    });

    // --- DJ Paneli İçin Socket.IO Olayları ---
    // DJ paneli çalma listesini güncellediğinde
    socket.on('update_dj_playlist', async ({ djUsername, newPlaylist }) => {
        if (!djChannels[djUsername]) {
            console.warn(`[DJ] Geçersiz DJ kanalı: ${djUsername}`);
            return;
        }
        console.log(`[DJ: ${djUsername}] Çalma listesi güncellendi:`, newPlaylist);
        djChannels[djUsername].playlist = newPlaylist;
        djChannels[djUsername].currentSongIndex = 0; // Başa sar
        // updateAsync yerine update kullanıldı
        await playlistsDB.update({ username: djUsername }, { $set: { playlist: newPlaylist } }, { upsert: true }); // Veritabanına kaydet
        startPlayingWithSync(djUsername); // DJ kanalını başlat
        // insertAsync yerine insert kullanıldı
        await activityLogDB.insert({ djUsername: djUsername, action: 'Çalma listesini güncelledi', timestamp: new Date(), playlist: newPlaylist });
    });

    // DJ panelinden şarkı atlama isteği geldiğinde
    socket.on('skip_dj_song', async ({ djUsername }) => { // async olarak işaretlendi
        if (!djChannels[djUsername]) {
            console.warn(`[DJ] Geçersiz DJ kanalı: ${djUsername}`);
            return;
        }
        console.log(`[DJ: ${djUsername}] Şarkı atlama isteği gönderdi.`);
        if (djChannels[djUsername].playlist.length > 0) {
            djChannels[djUsername].currentSongIndex = (djChannels[djUsername].currentSongIndex + 1) % djChannels[djUsername].playlist.length;
            startPlayingWithSync(djUsername);
            // insertAsync yerine insert kullanıldı
            await activityLogDB.insert({ djUsername: djUsername, action: 'Şarkı atladı', timestamp: new Date(), currentSong: djChannels[djUsername].currentSong });
        }
    });

    // DJ'e kendi kanalının durumunu gönderme
    socket.on('get_dj_radio_status', async (djUsername, callback) => { // async olarak işaretlendi
        const channel = djChannels[djUsername];
        // playlistsDB'den kaydedilmiş playlisti tekrar çekmek için (eğer bellekten silindiyse)
        const savedPlaylist = await playlistsDB.findOne({ username: djUsername }); // username olmalı, djUsername değil

        if (channel) {
            callback({
                isPlaying: channel.isPlaying,
                currentSong: channel.currentSong,
                playlist: savedPlaylist ? savedPlaylist.playlist : [], // Güncel playlisti veritabanından al
                availableSongs: availableSongs // DJ'ler de mevcut şarkıları görmeli
            });
        } else {
            callback({ isPlaying: false, message: 'DJ kanalınız bulunamadı.' });
        }
    });

    // Admin mikrofon sesi iletimi
    socket.on('admin_mic_audio', (audioData) => {
        // Admin'den gelen mikrofon sesini tüm dinleyicilere ilet
        socket.broadcast.emit('admin_mic_audio', audioData);
    });

    // Admin mikrofon durumu
    socket.on('admin_mic_status', (status) => {
        // Admin mikrofon durumunu tüm dinleyicilere ilet
        socket.broadcast.emit('admin_mic_status', status);
    });

    // DJ mikrofon sesi iletimi
    socket.on('dj_mic_audio', (data) => {
        // DJ'den gelen mikrofon sesini tüm dinleyicilere ilet
        socket.broadcast.emit('dj_mic_audio', data);
    });

    // DJ mikrofon durumu
    socket.on('dj_mic_status', (status) => {
        // DJ mikrofon durumunu tüm dinleyicilere ilet
        socket.broadcast.emit('dj_mic_status', status);
    });

    // Ses efektleri event'i
    socket.on('play_sound_effect', (data) => {
        console.log(`🎵 Ses efekti çalınıyor: ${data.effect}`);
        
        // Tüm dinleyicilere ses efekti gönder
        io.emit('sound_effect_played', {
            effect: data.effect,
            timestamp: data.timestamp,
            playedBy: socket.id
        });
    });


    socket.on('disconnect', () => {
        console.log('Kullanıcı bağlantısı kesildi:', socket.id);
        
        // Yeniden bağlanan kullanıcılar için dinleyici sayısını azaltma
        if (socket.handshake.auth && socket.handshake.auth.isReconnecting) {
            console.log('Kullanıcı yeniden bağlanıyor, dinleyici sayısı azaltılmıyor:', socket.id);
            return;
        }
        
        // Hangi kanalda olduğunu bulup dinleyici sayısını azalt
        Object.keys(socket.rooms).forEach(room => {
            if (room === 'general') {
                generalChannel.listeners = Math.max(0, generalChannel.listeners - 1);
                console.log(`Ana kanal dinleyici sayısı azaldı: ${generalChannel.listeners}`);
            } else if (djChannels[room]) {
                djChannels[room].listeners = Math.max(0, djChannels[room].listeners - 1);
                console.log(`${room} kanalı dinleyici sayısı azaldı: ${djChannels[room].listeners}`);
            }
        });
        io.emit('radio_status_update', getChannelStatuses()); // Dinleyici sayısını güncelle
    });
});

// Sunucuyu başlat
server.listen(PORT, async () => {
    console.log(`Sunucu http://localhost:${PORT} adresinde çalışıyor`);
    serverStartTime = Date.now(); // Sunucu başlangıç zamanını kaydet
    
    // Mevcut şarkıların sürelerini önceden yükle (performans için)
    console.log('Şarkı süreleri yükleniyor...');
    await preloadSongDurations();
    
    loadAvailableSongs(); // loadAvailableSongs async değil, bu yüzden await kullanmayın. Ama dikkat: availableSongs hemen dolmayabilir.
    await loadDjPlaylists(); // DJ çalma listelerini ve kanallarını yükle
    
    // Ana kanal için çalma listesi varsa başlat
    if (generalChannel.playlist && generalChannel.playlist.length > 0) {
        console.log('Ana kanal çalma listesi mevcut, şarkı başlatılıyor...');
        startPlayingWithSync('general'); // Ana kanalı başlat
    } else {
        console.log('Ana kanal çalma listesi boş, şarkı başlatılmıyor.');
    }
    
    // Periyodik olarak dinleyici sayısını kontrol et ve düzelt
    setInterval(() => {
        const connectedSockets = io.sockets.sockets.size;
        console.log(`Bağlı socket sayısı: ${connectedSockets}, Ana kanal dinleyici sayısı: ${generalChannel.listeners}`);
        
        // Dinleyici sayısı socket sayısından fazlaysa düzelt
        if (generalChannel.listeners > connectedSockets) {
            console.log('Dinleyici sayısı düzeltiliyor...');
            generalChannel.listeners = connectedSockets;
            io.emit('radio_status_update', getChannelStatuses());
        }
    }, 30000); // 30 saniyede bir kontrol et
    
    // Periyodik olarak şarkı pozisyonlarını senkronize et
    setInterval(() => {
        // Tüm aktif kanalların pozisyonlarını kontrol et
        if (generalChannel.isPlaying && generalChannel.currentSong) {
            const position = getSongPosition('general');
            const maxDuration = generalChannel.currentSongDuration || 0;
            
            // Şarkı bittiyse otomatik geçiş yap
            if (position >= maxDuration - 1) {
                console.log('Ana kanal şarkısı bitti, otomatik geçiş yapılıyor...');
                nextSong('general');
            }
        }
        
        // DJ kanallarını kontrol et
        for (const djUsername in djChannels) {
            const channel = djChannels[djUsername];
            if (channel.isPlaying && channel.currentSong) {
                const position = getSongPosition(djUsername);
                const maxDuration = channel.currentSongDuration || 0;
                
                if (position >= maxDuration - 1) {
                    console.log(`${djUsername} kanalı şarkısı bitti, otomatik geçiş yapılıyor...`);
                    nextSong(djUsername);
                }
            }
        }
    }, 1000); // Her saniye kontrol et
});

// Şarkı sürelerini önceden yükle (performans için)
async function preloadSongDurations() {
    try {
        const files = await fs.promises.readdir(MUSIC_DIR);
        const musicFiles = files.filter(file => {
            const ext = path.extname(file).toLowerCase();
            return ['.mp3', '.wav', '.ogg', '.aac', '.flac'].includes(ext);
        });
        
        console.log(`${musicFiles.length} şarkının süresi yükleniyor...`);
        
        // Paralel olarak süreleri yükle
        const durationPromises = musicFiles.map(async (file) => {
            try {
                const duration = await getRealSongDuration(file);
                console.log(`✅ ${file}: ${duration}s`);
                return { file, duration };
            } catch (error) {
                console.warn(`⚠️ ${file} süresi yüklenemedi:`, error.message);
                return { file, duration: 180 };
            }
        });
        
        const results = await Promise.all(durationPromises);
        
        // Cache'e kaydet
        results.forEach(({ file, duration }) => {
            songDurationCache.set(file, duration);
        });
        
        console.log(`✅ ${songDurationCache.size} şarkının süresi cache'lendi`);
    } catch (error) {
        console.error('Şarkı süreleri yüklenirken hata:', error);
    }
}

// --- Müzik Yönetimi Endpoint'leri ---

// Dosya yükleme endpoint'i
app.post('/upload-music', upload.array('musicFiles', 10), async (req, res) => {
    try {
        const files = req.files;
        const target = req.body.target; // 'general' veya 'dj'
        
        if (!files || files.length === 0) {
            return res.json({ success: false, message: 'Dosya seçilmedi' });
        }
        
        console.log(`${files.length} dosya yüklendi, hedef: ${target}`);
        
        // Yüklenen dosyaları availableSongs listesine ekle
        for (const file of files) {
            if (!availableSongs.includes(file.filename)) {
                availableSongs.push(file.filename);
            }
        }
        
        // Müzik dosyalarını yeniden yükle
        loadAvailableSongs();
        
        res.json({ 
            success: true, 
            message: `${files.length} dosya başarıyla yüklendi`,
            files: files.map(f => ({ name: f.filename, size: f.size }))
        });
        
    } catch (error) {
        console.error('Dosya yükleme hatası:', error);
        res.json({ success: false, message: 'Dosya yükleme hatası: ' + error.message });
    }
});

// Müzik dosyalarını listele endpoint'i
app.get('/get-music-files', (req, res) => {
    try {
        const type = req.query.type; // 'general' veya 'dj'
        
        if (!fs.existsSync(MUSIC_DIR)) {
            return res.json({ success: false, message: 'Müzik klasörü bulunamadı' });
        }
        
        fs.readdir(MUSIC_DIR, (err, files) => {
            if (err) {
                return res.json({ success: false, message: 'Dosyalar okunamadı' });
            }
            
            // Sadece müzik dosyalarını filtrele
            const musicFiles = files.filter(file => {
                const ext = path.extname(file).toLowerCase();
                return ['.mp3', '.wav', '.ogg', '.m4a'].includes(ext);
            });
            
            // Dosya bilgilerini al
            const fileInfos = musicFiles.map(file => {
                const filePath = path.join(MUSIC_DIR, file);
                const stats = fs.statSync(filePath);
                return {
                    name: file,
                    size: stats.size,
                    path: `/muziklerim/${file}`
                };
            });
            
            res.json({ 
                success: true, 
                files: fileInfos,
                type: type
            });
        });
        
    } catch (error) {
        console.error('Müzik dosyaları listelenirken hata:', error);
        res.json({ success: false, message: 'Dosyalar listelenirken hata: ' + error.message });
    }
});

// Müzik dosyası silme endpoint'i
app.post('/delete-music-file', async (req, res) => {
    try {
        const { fileName, type } = req.body;
        
        if (!fileName) {
            return res.json({ success: false, message: 'Dosya adı belirtilmedi' });
        }
        
        const filePath = path.join(MUSIC_DIR, fileName);
        
        // Dosyanın varlığını kontrol et
        if (!fs.existsSync(filePath)) {
            return res.json({ success: false, message: 'Dosya bulunamadı' });
        }
        
        // Dosyayı sil
        fs.unlinkSync(filePath);
        
        // availableSongs listesinden kaldır
        const index = availableSongs.indexOf(fileName);
        if (index > -1) {
            availableSongs.splice(index, 1);
        }
        
        // Çalma listelerinden de kaldır
        if (type === 'general') {
            generalChannel.playlist = generalChannel.playlist.filter(song => song !== fileName);
        } else if (type === 'dj') {
            // Tüm DJ kanallarından kaldır
            for (const djUsername in djChannels) {
                djChannels[djUsername].playlist = djChannels[djUsername].playlist.filter(song => song !== fileName);
            }
        }
        
        console.log(`Dosya silindi: ${fileName}`);
        
        res.json({ success: true, message: 'Dosya başarıyla silindi' });
        
    } catch (error) {
        console.error('Dosya silme hatası:', error);
        res.json({ success: false, message: 'Dosya silinirken hata: ' + error.message });
    }
});

// DJ kanallarına şarkı ekleme endpoint'i
app.post('/add-song-to-dj-playlist', async (req, res) => {
    try {
        const { songName, djUsername } = req.body;
        
        if (!songName || !djUsername) {
            return res.json({ success: false, message: 'Şarkı adı veya DJ kullanıcı adı eksik' });
        }
        
        if (!djChannels[djUsername]) {
            return res.json({ success: false, message: 'DJ kanalı bulunamadı' });
        }
        
        // Şarkıyı DJ'in çalma listesine ekle
        if (!djChannels[djUsername].playlist.includes(songName)) {
            djChannels[djUsername].playlist.push(songName);
            
            // Veritabanına kaydet
            await playlistsDB.update(
                { username: djUsername }, 
                { $set: { playlist: djChannels[djUsername].playlist } }, 
                { upsert: true }
            );
            
            console.log(`Şarkı DJ kanalına eklendi: ${songName} -> ${djUsername}`);
        }
        
        res.json({ success: true, message: 'Şarkı DJ kanalına eklendi' });
        
    } catch (error) {
        console.error('DJ kanalına şarkı ekleme hatası:', error);
        res.json({ success: false, message: 'Şarkı eklenirken hata: ' + error.message });
    }
});