import { SESClient, SendEmailCommand } from '@aws-sdk/client-ses';
import { applyCors, requireSupabaseUser } from './_authGuard.js';

const sesClient = new SESClient({
  region: process.env.AWS_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY,
  },
});

export default async function handler(req, res) {
  applyCors(req, res, { methods: 'OPTIONS,POST' });

  if (req.method === 'OPTIONS') {
    res.status(200).end();
    return;
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const caller = await requireSupabaseUser(req, res);
  if (!caller) return;

  const { to, subject, html, text } = req.body || {};

  if (!to || !subject || (!html && !text)) {
    return res.status(400).json({ success: false, message: 'Missing required fields (to, subject, html/text)' });
  }

  try {
    const sesCommand = new SendEmailCommand({
      Source: 'BattleHub <contact@battlehub.site>',
      Destination: {
        ToAddresses: Array.isArray(to) ? to : [to],
      },
      Message: {
        Subject: {
          Data: subject,
          Charset: 'UTF-8',
        },
        Body: {
          ...(html ? {
            Html: {
              Data: html,
              Charset: 'UTF-8',
            }
          } : {}),
          ...(text ? {
            Text: {
              Data: text,
              Charset: 'UTF-8',
            }
          } : {}),
        },
      },
    });

    const result = await sesClient.send(sesCommand);
    console.log(`[sendEmail] ✅ Amazon SES Email sent to ${to}, MessageId: ${result.MessageId}`);

    return res.status(200).json({ success: true, messageId: result.MessageId });
  } catch (error) {
    console.error('[sendEmail] Amazon SES error:', error);
    return res.status(500).json({ success: false, message: error.message || 'Failed to send email via SES' });
  }
}
