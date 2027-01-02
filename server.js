// Бот «Сәлем Маркет». Node 18+, нужен только express: npm install express
// Переменные на Render: BOT_TOKEN, STAFF_CHAT_ID
const express = require('express');
const crypto = require('crypto');

const { BOT_TOKEN, STAFF_CHAT_ID, RENDER_EXTERNAL_URL, PORT = 3000 } = process.env;
const SITE = 'https://salemmarket.github.io/Mini-market.kz/';
const SECRET = crypto.createHash('sha256').update('hook' + BOT_TOKEN).digest('hex');
const STATUS = { a: '✅ Принят', c: '🛒 Собирается', r: '📦 Готов' };

async function tg(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) console.error(method, data.description);
  return data;
}

// Проверяем, что заказ действительно пришёл из Telegram
function getUser(initData) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash');
  params.delete('hash');
  const check = [...params].map(([k, v]) => `${k}=${v}`).sort().join('\n');
  const key = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
  const sign = crypto.createHmac('sha256', key).update(check).digest('hex');
  const fresh = Date.now() / 1000 - Number(params.get('auth_date')) < 86400;
  return sign === hash && fresh ? JSON.parse(params.get('user')) : null;
}

const buttons = (userId) => ({
  inline_keyboard: [Object.entries(STATUS).map(([code, text]) => ({
    text, callback_data: `${code}:${userId}`,
  }))],
});

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.set('Access-Control-Allow-Origin', new URL(SITE).origin);
  res.set('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Заказ с сайта: { initData, items: [{name, qty, price}], phone, address }
app.post('/order', async (req, res) => {
  const { initData = '', items, phone, address } = req.body || {};
  const user = getUser(initData);
  if (!user) return res.status(401).json({ error: 'Откройте магазин через Telegram' });
  if (!Array.isArray(items) || !items.length || !phone) {
    return res.status(400).json({ error: 'Пустой заказ или нет телефона' });
  }
  const total = Number(req.body.total) ||
    items.reduce((s, i) => s + Number(i.price) * Number(i.qty), 0);
  const list = items.map((i) => `• ${i.name} × ${i.qty} = ${i.price * i.qty} ₸`).join('\n');
  const text = `🆕 Новый заказ\n${list}\nИтого: ${total} ₸\n` +
    `Тел: ${phone}\nАдрес: ${address || 'самовывоз'}`;
  const sent = await tg('sendMessage', {
    chat_id: STAFF_CHAT_ID, text, reply_markup: buttons(user.id),
  });
  if (!sent.ok) return res.status(502).json({ error: 'Не удалось отправить заказ' });
  await tg('sendMessage', { chat_id: user.id, text: `Заказ получен! Сумма: ${total} ₸` });
  res.json({ ok: true });
});

app.post('/webhook', async (req, res) => {
  if (req.get('X-Telegram-Bot-Api-Secret-Token') !== SECRET) return res.sendStatus(403);
  res.sendStatus(200);
  const { message, callback_query: cb } = req.body;

  if (message?.text?.startsWith('/start')) {
    await tg('sendMessage', {
      chat_id: message.chat.id,
      text: 'Сәлем! 👋 Супермаркет «Сәлем»\n📍 Астана, Sat City, блок L\n' +
        '🕐 Работаем 24/7\n📞 +7 705 602 1745',
      reply_markup: { inline_keyboard: [[{ text: '🛒 Открыть магазин', web_app: { url: SITE } }]] },
    });
  } else if (message?.text?.startsWith('/id')) {
    await tg('sendMessage', { chat_id: message.chat.id, text: String(message.chat.id) });
  } else if (cb && String(cb.message?.chat.id) === STAFF_CHAT_ID) {
    const [code, userId] = cb.data.split(':');
    if (!STATUS[code]) return;
    await tg('answerCallbackQuery', { callback_query_id: cb.id, text: STATUS[code] });
    const base = cb.message.text.split('\n\nСтатус:')[0];
    const edited = await tg('editMessageText', {
      chat_id: STAFF_CHAT_ID, message_id: cb.message.message_id,
      text: `${base}\n\nСтатус: ${STATUS[code]}`, reply_markup: buttons(userId),
    });
    if (edited.ok) {
      await tg('sendMessage', { chat_id: userId, text: `Ваш заказ: ${STATUS[code]}` });
    }
  }
});

app.listen(PORT, async () => {
  if (RENDER_EXTERNAL_URL) {
    await tg('setWebhook', { url: `${RENDER_EXTERNAL_URL}/webhook`, secret_token: SECRET });
  }
});
