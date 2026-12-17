const admin = require('firebase-admin');

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const db = admin.firestore();
const APP_ID = 'digitallibrary-4a135';

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, body: 'Method Not Allowed' };
  }

  try {
    const update = JSON.parse(event.body || '{}');
    const callback = update.callback_query;
    if (!callback) {
      return { statusCode: 200, body: 'OK' };
    }

    const [action, reqId] = (callback.data || '').split(':');
    const chatId = callback.message.chat.id;
    const messageId = callback.message.message_id;
    const oldCaption = callback.message.caption || '';

    const reqRef = db.doc(`artifacts/${APP_ID}/public/data/vip_requests/${reqId}`);
    const reqSnap = await reqRef.get();

    if (!reqSnap.exists) {
      await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ callback_query_id: callback.id, text: 'រកមិនឃើញសំណើនេះទេ!' })
      });
      return { statusCode: 200, body: 'OK' };
    }

    const reqData = reqSnap.data();
    let statusText = '';

    if (action === 'approve') {
      const vipRef = db.doc(`artifacts/${APP_ID}/public/data/vip_users/${reqData.email}`);
      const vipSnap = await vipRef.get();
      const now = Date.now();
      const currentExpire = vipSnap.exists && vipSnap.data().expiresAt > now ? vipSnap.data().expiresAt : now;
      const newExpire = currentExpire + reqData.months * 30 * 24 * 60 * 60 * 1000;
      const paidAmount = Number(reqData.price || 0);

      await vipRef.set({
        email: reqData.email,
        isVip: true,
        expiresAt: newExpire,
        lastPaidAmount: paidAmount,
        totalPaid: admin.firestore.FieldValue.increment(paidAmount),
        updatedAt: now
      }, { merge: true });

      await reqRef.update({ status: 'approved', approvedAt: now });
      statusText = `\n\n✅ បានអនុម័ត VIP (${reqData.months} ខែ) • $${paidAmount.toFixed(2)} រួចរាល់!`;
    } else if (action === 'reject') {
      await reqRef.update({ status: 'rejected', rejectedAt: Date.now() });
      statusText = `\n\n❌ បានបដិសេធសំណើនេះ!`;
    }

    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/editMessageCaption`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        message_id: messageId,
        caption: oldCaption + statusText
      })
    });

    await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ callback_query_id: callback.id, text: 'ជោគជ័យ!' })
    });

    return { statusCode: 200, body: 'OK' };
  } catch (err) {
    console.error('telegram-webhook error:', err);
    return { statusCode: 200, body: 'OK' };
  }
};
