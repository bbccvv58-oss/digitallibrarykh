const admin = require('firebase-admin');
const { S3Client, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

if (!admin.apps.length) {
  const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
  });
}

const db = admin.firestore();
const APP_ID = 'digitallibrary-4a135';

const s3 = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
  }
});

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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
    // 1. ពិនិត្យ Firebase ID Token
    const authHeader = event.headers.authorization || event.headers.Authorization || '';
    if (!authHeader.startsWith('Bearer ')) {
      return {
        statusCode: 401,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Unauthorized: Missing token' })
      };
    }

    const idToken = authHeader.replace('Bearer ', '').trim();
    const decodedToken = await admin.auth().verifyIdToken(idToken);
    const email = (decodedToken.email || '').trim().toLowerCase();

    if (!email) {
      return {
        statusCode: 401,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Unauthorized: No email found' })
      };
    }

    // 2. ទទួលទីតាំងឯកសារសៀវភៅក្នុង R2 (ឧ. "Pdf/book1.pdf")
    const { fileKey } = JSON.parse(event.body || '{}');
    if (!fileKey || typeof fileKey !== 'string' || fileKey.includes('..')) {
      return {
        statusCode: 400,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'Invalid fileKey' })
      };
    }

    // 3. ពិនិត្យសិទ្ធិ VIP ក្នុង Firestore (isVip === true និងមិនទាន់ផុតកំណត់ expiresAt)
    const vipDoc = await db
      .doc(`artifacts/${APP_ID}/public/data/vip_users/${email}`)
      .get();

    if (!vipDoc.exists) {
      return {
        statusCode: 403,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'VIP access required' })
      };
    }

    const vipData = vipDoc.data();
    const now = Date.now();
    if (!vipData.isVip || !vipData.expiresAt || Number(vipData.expiresAt) <= now) {
      return {
        statusCode: 403,
        headers: CORS_HEADERS,
        body: JSON.stringify({ error: 'VIP expired or inactive' })
      };
    }

    // 4. បង្កើត Link បណ្តោះអាសន្នពី Cloudflare R2 (ផុតកំណត់ក្នុង 5 នាទី)
    const cleanKey = fileKey.replace(/^\/+/, '');
    const command = new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME,
      Key: cleanKey
    });

    const url = await getSignedUrl(s3, command, { expiresIn: 300 });

    return {
      statusCode: 200,
      headers: CORS_HEADERS,
      body: JSON.stringify({ url, expiresIn: 300 })
    };
  } catch (err) {
    console.error('get-book error:', err);
    return {
      statusCode: 500,
      headers: CORS_HEADERS,
      body: JSON.stringify({ error: err.message })
    };
  }
};
