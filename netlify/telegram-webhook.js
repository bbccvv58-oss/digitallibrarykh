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
    return { statusCode: 200, body: 'OK' };
  }

  try {
    const update = JSON.parse(event.body || '{}');
    const callback = update.callback_query;
    if (!callback || !callback.data) {
      return { statusCode: 200, body: 'No callback' };
    }

    const adminChatId = String(process.env.TELEGRAM_ADMIN_CHAT_ID);
    if (String(callback.from.id) !== adminChatId) {
      return { statusCode: 200, body: 'Unauthorized' };
    }

    const [action, requestId] = callback.data.split(':');
    const reqRef = db.doc(`artifacts/${APP_ID}/public/data/vip_requests/${requestId}`);
    const reqSnap = await reqRef.get();

    if (!reqSnap.exists) {
      await answerCallback(callback.id, 'រកមិនឃើញសំណើនេះទេ!');
      return { statusCode: 200, body: 'Not found' };
    }

    const reqData = reqSnap.data();
    const chatId = callback.message.chat.id;
    const messageId = callback.message.message_id;

    if (action === 'approve') {
      const months = Number(reqData.months) || 1;
      const memberRef = db.doc(`artifacts/${APP_ID}/public/data/vip_members/${reqData.email}`);
      const memberSnap = await memberRef.get();
      const currentExp = memberSnap.exists ? Number(memberSnap.data().expiresAt || 0) : 0;
      const baseTime = currentExp > Date.now() ? currentExp : Date.now();
      const newExpiresAt = baseTime + months * 30 * 24 * 60 * 60 * 1000;

      await memberRef.set(
        {
          email: reqData.email,
          months,
          expiresAt: newExpiresAt,
          updatedAt: Date.now()
        },
        { merge: true }
      );

      await reqRef.update({ status: 'approved', approvedAt: Date.now() });
      await answerCallback(callback.id, `✅ បានបើក VIP ${months} ខែ ឱ្យ ${reqData.email}`);

      const expDateStr = new Date(newExpiresAt).toLocaleDateString('en-GB');
      await editCaption(
        chatId,
        messageId,
        `✅ បានអនុម័ត VIP រួចរាល់!\n• Email: ${reqData.email}\n• កញ្ចប់: ${reqData.label}\n• ផុតកំណត់: ${expDateStr}`
      );
    } else if (action === 'reject') {
      await reqRef.update({ status: 'rejected', rejectedAt: Date.now() });
      await answerCallback(callback.id, '❌ បានបដិសេធសំណើ');
      await editCaption(chatId, messageId, `❌ បានបដិសេធសំណើ VIP សម្រាប់៖ ${reqData.email}`);
    }

    return { statusCode: 200, body: 'Done' };
  } catch (err) {
    console.error('telegram-webhook error:', err);
    return { statusCode: 200, body: 'Error handled' };
  }
};

async function answerCallback(callbackQueryId, text) {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ callback_query_id: callbackQueryId, text, show_alert: true })
  });
}

async function editCaption(chatId, messageId, caption) {
  await fetch(`https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/editMessageCaption`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chat_id: chatId, message_id: messageId, caption, reply_markup: { inline_keyboard: [] } })
  });
}
