// public/dj-login.js

const socket = io(); // Socket.IO'yu kullanmıyoruz aslında HTTP POST için, ama template olarak kalsın
                     // Eğer yetkilendirme için Socket.IO kullanılacaksa gerekli olurdu.

const djUsernameInput = document.getElementById('dj-username');
const djPasswordInput = document.getElementById('dj-password');
const djLoginButton = document.getElementById('dj-login-button');
const djLoginMessage = document.getElementById('dj-login-message');

djLoginButton.addEventListener('click', async () => {
    const username = djUsernameInput.value.trim();
    const password = djPasswordInput.value.trim();

    if (!username || !password) {
        djLoginMessage.textContent = 'Kullanıcı adı ve parola boş bırakılamaz.';
        djLoginMessage.classList.remove('success');
        djLoginMessage.classList.add('error');
        return;
    }

    try {
        const response = await fetch('/dj-login-submit', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username, password })
        });
        const data = await response.json();

        if (data.success) {
            djLoginMessage.textContent = data.message;
            djLoginMessage.classList.remove('error');
            djLoginMessage.classList.add('success');
            // DJ Paneline yönlendir. Kullanıcı adını localStorage'da saklayabiliriz
            // veya URL parametresi olarak gönderebiliriz. Basitlik için localStorage.
            localStorage.setItem('djUsername', data.username);
            setTimeout(() => {
                window.location.href = '/dj-panel'; // DJ paneline yönlendir
            }, 1000);
        } else {
            djLoginMessage.textContent = data.message;
            djLoginMessage.classList.remove('success');
            djLoginMessage.classList.add('error');
        }
    } catch (error) {
        djLoginMessage.textContent = 'Giriş isteği sırasında hata oluştu. Sunucuya ulaşılamıyor.';
        djLoginMessage.classList.remove('success');
        djLoginMessage.classList.add('error');
        console.error('DJ Giriş Hata:', error);
    }
});

djUsernameInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        djLoginButton.click();
    }
});

djPasswordInput.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
        djLoginButton.click();
    }
});