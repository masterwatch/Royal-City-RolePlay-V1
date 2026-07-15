require('dotenv').config();
const express = require('express');
const session = require('express-session');
const axios = require('axios');
const path = require('path');
const fs = require('fs');
const app = express();

app.use(express.json());

// مسار تخزين السلع
const PRODUCTS_FILE = path.join(__dirname, 'products.json');

// دالة لقراءة السلع من الملف
function getProducts() {
    if (!fs.existsSync(PRODUCTS_FILE)) {
        fs.writeFileSync(PRODUCTS_FILE, JSON.stringify([]));
    }
    const data = fs.readFileSync(PRODUCTS_FILE, 'utf8');
    return JSON.parse(data || '[]');
}

// دالة لحفظ السلع
function saveAllProducts(products) {
    fs.writeFileSync(PRODUCTS_FILE, JSON.stringify(products, null, 2));
}

// دالة لحفظ سلعة جديدة منفردة
function saveProduct(newProduct) {
    const products = getProducts();
    products.push(newProduct);
    saveAllProducts(products);
}

// إعداد الجلسات (Sessions)
app.use(session({
    secret: process.env.SESSION_SECRET || 'fallback-secret-key-123',
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 60000 * 60 * 24 } // بقاء الجلسة نشطة لمدة 24 ساعة
}));

// جلب متغيرات البيئة
const CLIENT_ID = process.env.DISCORD_CLIENT_ID;
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET;
const REDIRECT_URI = process.env.DISCORD_REDIRECT_URI;
const GUILD_ID = process.env.DISCORD_GUILD_ID;
const ROOM_URL = process.env.DISCORD_ROOM_URL;

// جلب الرتب الإدارية المتعددة وتحويلها إلى مصفوفة نظيفة ومضمونة
const ADMIN_ROLES_RAW = process.env.DISCORD_ADMIN_ROLE_ID || '';
const adminRolesArray = ADMIN_ROLES_RAW.split(',').map(role => role.trim()).filter(role => role.length > 0);

// التحقق من تسجيل الدخول لحماية المتجر
function requireAuth(req, res, next) {
    if (req.session && req.session.user) {
        return next();
    }
    res.redirect('/login-page');
}

// صفحة تسجيل الدخول (تظل مدمجة لسرعة الاستجابة ومنع المشاكل)
app.get('/login-page', (req, res) => {
    if (req.session && req.session.user) {
        return res.redirect('/shop');
    }
    res.send(`
        <!DOCTYPE html>
        <html lang="ar" dir="rtl">
        <head>
            <meta charset="UTF-8">
            <title>تسجيل الدخول - Royal City</title>
            <script src="https://cdn.tailwindcss.com"></script>
            <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
        </head>
        <body class="bg-[#0d0d12] flex items-center justify-center h-screen">
            <div class="bg-[#12121a] p-8 rounded-xl border border-yellow-600/30 shadow-2xl text-center max-w-sm w-full">
                <div class="w-24 h-24 rounded-full border-2 border-yellow-600/50 overflow-hidden mx-auto mb-4 flex items-center justify-center bg-[#0d0d12]">
                    <img src="https://cdn.discordapp.com/attachments/1515572498312331294/1526993804475895919/ChatGPT_Image_13_2026_06_06_25_.png?ex=6a590b4d&is=6a57b9cd&hm=3b6ea438fe42d942280cf31c115ef2f86b94402eba3a5b748b5fcd019c0ecd41&" alt="Royal City Logo" class="w-full h-full object-cover">
                </div>
                <h2 class="text-2xl font-bold text-amber-400 mb-2">Royal City RolePlay V1</h2>
                <p class="text-gray-400 text-sm mb-6">يجب عليك تسجيل الدخول عبر حسابك في ديسكورد لتتمكن من تصفح المتجر والأسعار.</p>
                <a href="/auth/discord" class="w-full justify-center bg-[#5865F2] hover:bg-[#4752C4] text-white px-5 py-3 rounded-lg font-medium transition flex items-center gap-3">
                    <i class="fa-brands fa-discord text-xl"></i>
                    تسجيل الدخول بديسكورد
                </a>
            </div>
        </body>
        </html>
    `);
});

// إرسال المستخدم لديسكورد
app.get('/auth/discord', (req, res) => {
    const discordAuthUrl = `https://discord.com/api/oauth2/authorize?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT_URI)}&response_type=code&scope=identify%20guilds%20guilds.members.read`;
    res.redirect(discordAuthUrl);
});

// معالجة عودة المستخدم من ديسكورد والتحقق من صلاحياته
app.get('/auth/discord/callback', async (req, res) => {
    const code = req.query.code;
    if (!code) return res.redirect('/login-page');

    try {
        const tokenResponse = await axios.post('https://discord.com/api/oauth2/token', new URLSearchParams({
            client_id: CLIENT_ID,
            client_secret: CLIENT_SECRET,
            grant_type: 'authorization_code',
            code: code,
            redirect_uri: REDIRECT_URI,
        }), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });

        const accessToken = tokenResponse.data.access_token;

        const memberResponse = await axios.get(`https://discord.com/api/users/@me/guilds/${GUILD_ID}/member`, {
            headers: { Authorization: `Bearer ${accessToken}` }
        });

        const userRoles = memberResponse.data.roles || [];
        const username = memberResponse.data.user.username;
        const avatar = memberResponse.data.user.avatar;
        const userId = memberResponse.data.user.id;

        const isAdmin = userRoles.some(role => adminRolesArray.includes(role));

        req.session.user = {
            username: username,
            avatar: `https://cdn.discordapp.com/avatars/${userId}/${avatar}.png`,
            isAdmin: isAdmin
        };

        res.redirect('/shop');

    } catch (error) {
        console.error("حدث خطأ أثناء الاتصال بديسكورد:", error.message);
        res.status(500).send("عذراً، يجب أن تكون عضواً داخل السيرفر لتتمكن من تسجيل الدخول.");
    }
});

// قراءة ملف index.html مباشرة من المجلد الرئيسي وتمريره للمتصفح
app.get('/shop', requireAuth, (req, res) => {
    res.sendFile(path.join(__dirname, 'index.html'));
});

// مشاركة بيانات الحساب الجاري ورابط الشراء مع الواجهات
app.get('/api/me', requireAuth, (req, res) => {
    res.json({
        ...req.session.user,
        roomUrl: ROOM_URL || 'https://discord.gg/'
    });
});

// مسار لجلب المنتجات
app.get('/api/products', requireAuth, (req, res) => {
    res.json(getProducts());
});

// مسار لإضافة منتج جديد (محمي ومقيد للآدمن فقط)
app.post('/api/products', requireAuth, (req, res) => {
    if (!req.session.user.isAdmin) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بإضافة السلع.' });
    }

    const { name, description, price, image } = req.body;
    if (!name || !description || !price || !image) {
        return res.status(400).json({ success: false, message: 'يرجى إكمال جميع الخانات.' });
    }

    const newProduct = {
        id: Date.now(),
        name,
        description,
        price: parseFloat(price),
        image
    };

    saveProduct(newProduct);
    res.json({ success: true, product: newProduct });
});

// مسار لتعديل منتج قائم (آدمن فقط)
app.put('/api/products/:id', requireAuth, (req, res) => {
    if (!req.session.user.isAdmin) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بتعديل السلع.' });
    }

    const productId = Number(req.params.id);
    const { name, description, price, image } = req.body;

    let products = getProducts();
    const productIndex = products.findIndex(p => Number(p.id) === productId);

    if (productIndex === -1) {
        return res.status(404).json({ success: false, message: 'السلعة غير موجودة.' });
    }

    products[productIndex] = {
        id: products[productIndex].id,
        name: name || products[productIndex].name,
        description: description || products[productIndex].description,
        price: price ? parseFloat(price) : products[productIndex].price,
        image: image || products[productIndex].image
    };

    saveAllProducts(products);
    res.json({ success: true, product: products[productIndex] });
});

// مسار لحذف منتج (آدمن فقط)
app.delete('/api/products/:id', requireAuth, (req, res) => {
    if (!req.session.user.isAdmin) {
        return res.status(403).json({ success: false, message: 'غير مصرح لك بحذف السلع.' });
    }

    const productId = Number(req.params.id);
    let products = getProducts();
    const filteredProducts = products.filter(p => Number(p.id) !== productId);

    if (products.length === filteredProducts.length) {
        return res.status(404).json({ success: false, message: 'السلعة غير موجودة بالفعل.' });
    }

    saveAllProducts(filteredProducts);
    res.json({ success: true, message: 'تم حذف السلعة بنجاح.' });
});

// الخروج
app.get('/logout', (req, res) => {
    if (req.session) {
        req.session.destroy();
    }
    res.redirect('/login-page');
});

// تحويل افتراضي
app.get('/', (req, res) => {
    res.redirect('/shop');
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`الموقع يعمل حالياً على: http://localhost:${PORT}`);
});