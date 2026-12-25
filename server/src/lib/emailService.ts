import { Resend } from "resend";
import { isReplyMailbox } from "./emailAddress";

// Email provider configuration
const EMAIL_PROVIDER = 'resend';
const DEFAULT_FROM_EMAIL = process.env.EMAIL_FROM || 'support@twopiggyhavefun.uk';
const DEFAULT_FROM_NAME = process.env.EMAIL_FROM_NAME || 'Wishlist App';
// 系統信的寄件地址只用來寄，沒有人收。用戶按「回覆」要寄到有人看的客服信箱。
const SUPPORT_MAILBOX = 'support@eclawbot.com';

console.log(`[EmailService] Initializing with provider: ${EMAIL_PROVIDER}`);

// Initialize Resend Client
let resend: Resend | null = null;
if (process.env.RESEND_API_KEY) {
    resend = new Resend(process.env.RESEND_API_KEY);
    console.log('[EmailService] Resend configured; credential details withheld');
} else {
    console.warn(`[EmailService] RESEND_API_KEY is missing! Email sending will fail.`);
}

// Send via Resend
const sendViaResend = async (to: string, subject: string, html: string, replyTo?: string): Promise<{ success: boolean; error?: string; id?: string }> => {
    if (replyTo !== undefined && !isReplyMailbox(replyTo)) return { success: false, error: 'Invalid reply mailbox' };
    if (!resend || !process.env.RESEND_API_KEY) {
        return { success: false, error: 'Resend not configured' };
    }

    try {
        const response = await resend.emails.send({
            from: `${DEFAULT_FROM_NAME} <${DEFAULT_FROM_EMAIL}>`,
            to: [to],
            subject: subject,
            html: html,
            replyTo: replyTo ?? SUPPORT_MAILBOX,
        });

        if (response.error) {
            console.error('[Resend] Send rejected; provider details withheld');
            return { success: false, error: response.error.message };
        }


        console.log(`✅ [Resend] Email sent successfully! ID: ${response.data?.id}`);
        return { success: true, id: response.data?.id };
    } catch (error: any) {
        console.error('[Resend] Send unavailable; request and provider details withheld');
        return { success: false, error: error.message };
    }
};

export const sendEmail = async (to: string, subject: string, html: string, replyTo?: string): Promise<{ success: boolean; error?: string; log?: string; id?: string }> => {
    console.log('[EmailService] Mail requested; recipient and link details withheld');

    // Try Resend (Sole Provider)
    try {
        const result = await sendViaResend(to, subject, html, replyTo);

        if (result.success) {
            return { success: true, log: `Sent via Resend (ID: ${result.id})`, id: result.id };
        }

        throw new Error(result.error || 'Resend failed');
    } catch (error: any) {
        console.error('[EmailService] Sending failed; request and provider details withheld');
        return {
            success: false,
            error: `Email sending failed: ${error.message || 'Unknown error'}`,
            log: `Resend: ${error.message}`
        };
    }
};
