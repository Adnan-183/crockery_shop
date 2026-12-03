import { MailerOptions, MailerOptionsFactory } from "@nestjs-modules/mailer";
import { HandlebarsAdapter } from "@nestjs-modules/mailer/adapters/handlebars.adapter";
import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

/** Strips whitespace and one pair of surrounding quotes, as pasted into env dashboards. */
const unwrap = (value: string | undefined) =>
    (value ?? "").trim().replace(/^(["'])(.*)\1$/, "$2").trim();

/**
 * SMTP password as the server expects it. Gmail App Passwords are 16 letters that
 * Google displays in groups ("abcd efgh ijkl mnop"); copied with the spaces they
 * are rejected, so for Gmail all whitespace is removed. Other servers get the
 * value as-is apart from surrounding whitespace/quotes.
 */
export function normalizeSmtpPassword(host: string | undefined, raw: string | undefined): string {
    const pass = unwrap(raw);
    return /(^|\.)gmail\.com$/i.test(unwrap(host)) ? pass.replace(/\s+/g, "") : pass;
}

/**
 * Sender for every email. Providers such as Brevo only send from a verified
 * address, so MAIL_FROM is configurable; without it the SMTP login user is used
 * (what Gmail does anyway), then the old placeholder.
 */
export function mailFrom(from: string | undefined, name: string | undefined, user: string): string {
    const address = unwrap(from) || (user.includes("@") ? user : "") || "no-reply@e-commerce.com";
    const display = (unwrap(name) || "E-Commerce").replace(/"/g, "");
    return `"${display}" <${address}>`;
}

@Injectable()
export class MailConfigs  implements MailerOptionsFactory {
    private readonly logger = new Logger(MailConfigs.name);

    constructor(private config: ConfigService){}

    createMailerOptions(): MailerOptions{
        const host = unwrap(this.config.get<string>('SMTP_HOST'));
        const user = unwrap(this.config.get<string>('MAIL_USER'));
        const pass = normalizeSmtpPassword(host, this.config.get<string>('MAIL_PASS'));
        // Safe diagnostics only: never the password, just whether it has the expected shape.
        const from = mailFrom(this.config.get<string>('MAIL_FROM'), this.config.get<string>('MAIL_FROM_NAME'), user);
        this.logger.log(`SMTP ${host}:${this.config.get('SMTP_PORT')} as ${user || '(no MAIL_USER)'}; password length ${pass.length}; from ${from}`);

        return {
            transport: {
                host,
                port: this.config.get<number>('SMTP_PORT'),
                secure: false,
                auth: { user, pass },
            },
            defaults: {
                from,
            },
            template: {
                dir: process.cwd() + '/templates',
                adapter: new HandlebarsAdapter(),
                options: {
                    strict: true,
                }
            },

        };
    }

}
