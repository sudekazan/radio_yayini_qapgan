const express = require('express');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const app = express();
const PORT = 8001;

// Stream endpoint'leri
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
    
    console.log(`🎵 Stream başlatıldı: ${channel} kanalı`);
    
    // Şu an çalan şarkıyı al (ana uygulamadan)
    let currentSong = getCurrentSongForChannel(channel);
    
    if (currentSong) {
        const songPath = path.join(__dirname, 'muziklerim', currentSong);
        
        if (fs.existsSync(songPath)) {
            const fileStream = fs.createReadStream(songPath);
            fileStream.pipe(res);
            
            fileStream.on('error', (err) => {
                console.error('❌ Stream hatası:', err);
                res.end();
            });
            
            fileStream.on('end', () => {
                console.log('✅ Stream tamamlandı');
                res.end();
            });
        } else {
            console.error('❌ Şarkı dosyası bulunamadı:', songPath);
            res.status(404).send('Şarkı bulunamadı');
        }
    } else {
        res.status(404).send('Kanal bulunamadı veya şarkı çalmıyor');
    }
});

// Ana uygulamadan şarkı bilgisi alma
function getCurrentSongForChannel(channel) {
    // Bu fonksiyon ana uygulamadan (app.js) şarkı bilgisini alacak
    // Şimdilik sabit değerler kullanıyoruz
    if (channel === 'general') {
        return 'maNga - Yad Eller.mp3';
    } else if (channel === 'dj') {
        return 'Kubilay Aka feat. Hayko Cepkin - GAMZENDEKİ ÇUKUR (Çukur Dizi Müziği.mp3';
    }
    return null;
}

// Stream durumu
app.get('/status/:channel', (req, res) => {
    const channel = req.params.channel;
    
    // Basit durum bilgisi
    res.json({
        channel: channel,
        status: 'active',
        timestamp: new Date().toISOString()
    });
});

app.listen(PORT, () => {
    console.log(`🎵 Stream server http://localhost:${PORT} adresinde çalışıyor`);
    console.log('📡 Stream URL\'leri:');
    console.log(`- Ana Kanal: http://localhost:${PORT}/stream/general`);
    console.log(`- DJ Kanalı: http://localhost:${PORT}/stream/dj`);
    console.log('');
    console.log('🎧 Winamp için kullanılacak URL\'ler:');
    console.log(`- Ana Kanal: http://localhost:8000/radio`);
    console.log(`- DJ Kanalı: http://localhost:8000/dj`);
}); 