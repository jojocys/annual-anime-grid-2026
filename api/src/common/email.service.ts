import { Inject, Injectable, Logger } from '@nestjs/common';
import { Locale } from '@prisma/client';

interface Email { to: string; subject: string; html: string; text?: string; locale?: Locale }

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  constructor(@Inject('CONFIG') private readonly cfg: Record<string, string>) {}

  async send(email: Email): Promise<void> {
    if (this.cfg.EMAIL_PROVIDER === 'resend' && this.cfg.RESEND_API_KEY) {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.cfg.RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: this.cfg.EMAIL_FROM,
          to: [email.to],
          subject: email.subject,
          html: email.html,
          text: email.text,
        }),
      });
      if (!res.ok) {
        this.logger.error(`Resend send failed: ${res.status} ${await res.text()}`);
        throw new Error('email_send_failed');
      }
      return;
    }
    this.logger.log(`[stub email] to=${email.to} subj="${email.subject}"`);
  }
}
