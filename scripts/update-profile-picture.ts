import * as fs from 'fs';
import * as path from 'path';
import * as dotenv from 'dotenv';
import makeWASocket, {
  useMultiFileAuthState,
  Browsers,
  fetchLatestBaileysVersion,
} from '@whiskeysockets/baileys';
import pino from 'pino';

// Load environment variables from .env
dotenv.config();

async function main() {
  const args = process.argv.slice(2);
  const imagePathArg = args.find((a) => !a.startsWith('--'));
  const providerArg = args
    .find((a) => a.startsWith('--provider='))
    ?.split('=')[1];

  if (!imagePathArg) {
    console.error('\n❌ Usage:');
    console.error('  npm run update-profile-pic <path-to-image>');
    console.error(
      '  Example: npm run update-profile-pic ./assets/avatar.png\n',
    );
    console.error('Options:');
    console.error('  --provider=meta     (Force Meta Cloud API)');
    console.error(
      '  --provider=baileys  (Force Baileys WhatsApp Web Gateway)\n',
    );
    process.exit(1);
  }

  const resolvedPath = path.resolve(process.cwd(), imagePathArg);
  if (!fs.existsSync(resolvedPath)) {
    console.error(`\n❌ Image file not found at: ${resolvedPath}\n`);
    process.exit(1);
  }

  const stats = fs.statSync(resolvedPath);
  const fileBytes = stats.size;
  const ext = path.extname(resolvedPath).toLowerCase();
  const mimeType = ext === '.png' ? 'image/png' : 'image/jpeg';

  const provider = (
    providerArg ||
    process.env.WHATSAPP_PROVIDER ||
    'meta'
  ).toLowerCase();

  console.log('======================================================');
  console.log(`🖼️  Emmaus Profile Picture Uploader`);
  console.log(
    `📂 Image Path: ${resolvedPath} (${(fileBytes / 1024).toFixed(1)} KB)`,
  );
  console.log(`🌐 Active Provider: ${provider.toUpperCase()}`);
  console.log('======================================================\n');

  if (provider === 'meta' || provider === 'cloud' || provider === 'cloud_api') {
    await updateMetaProfilePic(resolvedPath, fileBytes, mimeType);
  } else {
    await updateBaileysProfilePic(resolvedPath);
  }
}

async function updateMetaProfilePic(
  filePath: string,
  fileSize: number,
  mimeType: string,
) {
  const phoneId = process.env.WHATSAPP_PHONE_ID;
  const token = process.env.WHATSAPP_TOKEN;

  if (!phoneId || !token) {
    console.error(
      '❌ Error: WHATSAPP_PHONE_ID or WHATSAPP_TOKEN is missing in your .env file.',
    );
    process.exit(1);
  }

  try {
    console.log('⏳ Step 1/3: Creating Meta Graph API upload session...');
    const sessionUrl = `https://graph.facebook.com/v22.0/app/uploads?file_length=${fileSize}&file_type=${encodeURIComponent(mimeType)}&access_token=${encodeURIComponent(token)}`;
    const sessionRes = await fetch(sessionUrl, { method: 'POST' });
    const sessionData: any = await sessionRes.json();

    const uploadSessionId = sessionData?.id;
    if (!uploadSessionId) {
      throw new Error(
        `Failed to create upload session: ${JSON.stringify(sessionData)}`,
      );
    }
    console.log(`✅ Upload session created: ${uploadSessionId}`);

    console.log('⏳ Step 2/3: Uploading binary image data...');
    const fileBuffer = fs.readFileSync(filePath);

    const uploadRes = await fetch(
      `https://graph.facebook.com/v22.0/${uploadSessionId}`,
      {
        method: 'POST',
        headers: {
          Authorization: `OAuth ${token}`,
          file_offset: '0',
          'Content-Type': 'application/octet-stream',
        },
        body: fileBuffer,
      },
    );
    const uploadData: any = await uploadRes.json();

    const handle = uploadData?.h;
    if (!handle) {
      throw new Error(
        `Failed to receive file handle: ${JSON.stringify(uploadData)}`,
      );
    }
    console.log(`✅ File handle received: ${handle}`);

    console.log('⏳ Step 3/3: Updating WhatsApp Business profile picture...');
    const profileRes = await fetch(
      `https://graph.facebook.com/v22.0/${phoneId}/whatsapp_business_profile`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          profile_picture_handle: handle,
        }),
      },
    );
    const profileData: any = await profileRes.json();

    if (profileData?.success) {
      console.log(
        '\n🎉 SUCCESS! Bot profile picture successfully updated on Meta Cloud API.',
      );
    } else {
      console.log('\n✅ Profile picture response:', profileData);
    }
  } catch (error: any) {
    console.error('\n❌ Meta API Upload Error:', error.message || error);
    process.exit(1);
  }
}

async function updateBaileysProfilePic(filePath: string) {
  console.log('⏳ Initializing Baileys session...');
  try {
    const { state, saveCreds } =
      await useMultiFileAuthState('baileys_auth_info');

    let version: [number, number, number] = [2, 3000, 1015901307];
    try {
      const v = await fetchLatestBaileysVersion();
      if (v?.version) version = v.version;
    } catch {}

    const sock = makeWASocket({
      version,
      auth: state,
      logger: pino({ level: 'silent' }) as any,
      browser: Browsers
        ? Browsers.macOS('Desktop')
        : ['Ubuntu', 'Chrome', '20.0.04'],
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update: any) => {
      const { connection } = update;
      if (connection === 'open') {
        const userJid = sock.user?.id;
        console.log(`✅ Connected as ${userJid}`);
        console.log('⏳ Updating profile picture...');

        try {
          const fileBuffer = fs.readFileSync(filePath);
          await (sock as any).updateProfilePicture(userJid, fileBuffer);
          console.log('\n🎉 SUCCESS! Bot profile picture updated via Baileys.');
          sock.end(undefined);
          process.exit(0);
        } catch (err: any) {
          console.error('❌ Failed to update Baileys profile pic:', err);
          sock.end(undefined);
          process.exit(1);
        }
      }
    });
  } catch (err: any) {
    console.error('❌ Baileys Error:', err);
    process.exit(1);
  }
}

main();
