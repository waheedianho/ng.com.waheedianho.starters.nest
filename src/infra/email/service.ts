import { Injectable } from '@nestjs/common'
import { OnEvent } from '@nestjs/event-emitter'
import fs from 'fs'
import handlebars from 'handlebars'
import { Transporter } from 'nodemailer'
import SMTPTransport from 'nodemailer/lib/smtp-transport'
import path from 'path'

import { EventNameEnum } from '@/libs/event/types'

import { ErrorType, ILoggerAdapter } from '../logger'
import { ISecretsAdapter } from '../secrets'
import { IEmailAdapter } from './adapter'

@Injectable()
export class EmailService implements IEmailAdapter {
  private partialsRegistered = false

  constructor(
    private readonly secrets: ISecretsAdapter,
    private readonly logger: ILoggerAdapter,
    private readonly transporter: Transporter<SMTPTransport.SentMessageInfo>
  ) {
    this.registerPartials()
  }

  private registerPartials(): void {
    if (this.partialsRegistered) return

    const templatesDir = path.join(__dirname, 'templates')
    const headerPath = path.join(templatesDir, 'header.handlebars')
    const footerPath = path.join(templatesDir, 'footer.handlebars')

    if (fs.existsSync(headerPath)) {
      handlebars.registerPartial('header', fs.readFileSync(headerPath, 'utf8'))
    }

    if (fs.existsSync(footerPath)) {
      handlebars.registerPartial('footer', fs.readFileSync(footerPath, 'utf8'))
    }

    handlebars.registerHelper('year', () => new Date().getFullYear())

    this.partialsRegistered = true
  }

  async send(input: SendEmailInput): Promise<SendEmailOutput> {
    this.registerPartials()

    /* eslint-disable-next-line security/detect-non-literal-fs-filename */
    const source = fs.readFileSync(path.join(__dirname, `/templates/${input.template}.handlebars`), 'utf8')
    const compiledTemplate = handlebars.compile(source)

    const templateContext = {
      year: new Date().getFullYear(),
      appName: this.secrets.EMAIL.FROM_NAME,
      supportEmail: this.secrets.EMAIL.FROM,
      subject: input.subject,
      ...input.payload
    }

    const options = () => {
      return {
        from: {
          name: this.secrets.EMAIL.FROM_NAME,
          address: this.secrets.EMAIL.FROM
        },
        to: input.email,
        subject: input.subject,
        html: compiledTemplate(templateContext)
      }
    }

    return new Promise((res, rej) => {
      this.transporter.sendMail(options(), (error, info) => {
        if (error) {
          return rej(error)
        }

        return res(info)
      })
    })
  }

  @OnEvent(EventNameEnum.SEND_EMAIL)
  async handleSendEmailEvent(payload: SendEmailInput) {
    try {
      this.logger.info({ message: `Sending email to ${payload.email}` })
      await this.send(payload)
      this.logger.info({ message: 'email sended successfully.' })
    } catch (e: unknown) {
      this.logger.error(e as ErrorType, `failed to send email to ${payload.email}`)
    }
  }
}

export type SendEmailInput = {
  subject: string
  email: string
  template: string
  payload: object
}

export type SendEmailOutput = SMTPTransport.SentMessageInfo
