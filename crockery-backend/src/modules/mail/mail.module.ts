import { MailerModule, MailerService } from "@nestjs-modules/mailer";
import { Module } from "@nestjs/common";
import { MailService } from "./mail.services";
import { MailConfigs } from "../../config";

@Module({
    imports:[
        MailerModule.forRootAsync({
            useClass: MailConfigs,
        }),
    ],
    exports: [MailService],
    providers: [MailService],
})
export class MailModule {}