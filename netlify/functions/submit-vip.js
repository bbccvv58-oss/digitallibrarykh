const admin = require('firebase-admin');

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const db = admin.firestore();
const APP_ID = 'digitallibrary-4a135';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 200, headers: CORS_HEADERS, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: CORS_HEADERS, body: 'Method Not Allowed' };
  }

  try {
    const { email, name, months, price, label, imageBase64 } = JSON.parse(event.body || '{}');
    if (!email || !months || !imageBase64) {
      return { statusCode: 400, headers: CORS_HEADERS, body: JSON.stringify({ error: 'Missing required fields' }) };
    }

    const cleanEmail = email.trim().toLowerCase();
    const reqRef = await db.collection(`artifacts/${APP_ID}/public/data/vip_requests`).add({
      email: cleanEmail,
      name: name || '',
      months: Number(months),
      price: Number(price),
      label: label || `${months} ខែ`,
      status: 'pending',
      createdAt: Date.now()
    });

    const base64Data = imageBase64.replace(/^data:image\/\w+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');

    const formData = new FormData();
    formData.append('chat_id', process.env.TELEGRAM_ADMIN_CHAT_ID);
    formData.append('photo', new Blob([buffer], { type: 'image/jpeg' }), 'receipt.jpg');
    formData.append(
      'caption',
      `👑 សំណើដំឡើង VIP ថ្មី!\n• Email: ${cleanEmail}\n${name ? `• ឈ្មោះ: ${name}\n` : ''}• កញ្ចប់: ${label} ($${price})\n• លេខសំណើ: ${reqRef.id}`
    );
    formData.append(
      'reply_markup',
      JSON.stringify({
        inline_keyboard: [
          [
            { text: `✅ អនុម័ត VIP (${months} ខែ)`, callback_data: `approve:${reqRef.id}` },
            { text: '❌ បដិសេធ', callback_data: `reject:${reqRef.id}` }
          ]
        ]
      })
    );

    const tgRes = await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendPhoto`, {
      method: 'POST',
      body: formData
    });

    if (!tgRes.ok) {
      const errText = await tgRes.text();
      // Fallback: ផ្ញើសារអក្សរ + ប៊ូតុង Approve ទៅ Telegram ភ្លាម បើ sendPhoto បរាជ័យ
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: process.env.TELEGRAM_ADMIN_CHAT_ID,
          text: `👑 សំណើដំឡើង VIP ថ្មី!\n• Email: ${cleanEmail}\n${name ? `• ឈ្មោះ: ${name}\n` : ''}• កញ្ចប់: ${label} ($${price})\n• លេខសំណើ: ${reqRef.id}\n\n⚠️ (ផ្ញើរូបមិនបាន: ${errText})`,
          reply_markup: {
            inline_keyboard: [
              [
                { text: `✅ អនុម័ត VIP (${months} ខែ)`, callback_data: `approve:${reqRef.id}` },
                { text: '❌ បដិសេធ', callback_data: `reject:${reqRef.id}` }
              ]
            ]
          }
        })
      });
    }

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ success: true, requestId: reqRef.id })
    };
  } catch (err) {
    console.error('submit-vip error:', err);
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: err.message })
    };
  }
};
