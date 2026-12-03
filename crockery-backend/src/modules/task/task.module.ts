import { Module } from "@nestjs/common";
import { TaskService } from "./task.service";
import { MailService } from "../mail/mail.services";


@Module({

    exports: [TaskService],
    providers: [TaskService, MailService],
})
export class TaskModule {}