# Deer CRM

**Deer CRM helps entrepreneurs in Kyrgyzstan take their first steps toward business automation.**

Small teams often manage sales through WhatsApp and phone calls. Finding time to learn a complex CRM can be difficult when the same people also serve customers. Deer brings those familiar conversations into a simple sales board where everyone can see what a customer needs, who is responsible and when to follow up.

Our goal is to make automation part of everyday work for more local businesses. By sharing Deer as open source, we invite entrepreneurs and developers to build tools together, adapt them to local needs and share what works with other teams.

[Try the demo](#run-the-demo) · [Explore the integrations](#communication-channels) · [Contribute](CONTRIBUTING.md) · [Report a security issue](SECURITY.md)

![Deer CRM on desktop and mobile in Russian with seven demo deals grouped by lead, first contact and proposal](docs/pipeline.png)

*Desktop and mobile views of the same sales board. All seven deals use sample data.*

## Communication channels

| Channel | What the team can do | Implementation |
| --- | --- | --- |
| WhatsApp chat and calls | Pair a line, exchange messages and media, answer voice and video calls, and review the call journal. Requires a separate AstraCalls service. | [Inbox](BackEnd/src/routes/inbox) · [Calls](BackEnd/src/routes/whatsapp-calls) · [Browser controls](FrontEnd/src/components/wa-calls) |
| Official Meta WhatsApp Cloud API | Connect a business number through Embedded Signup, receive webhooks, manage templates and track delivery. | [Meta adapter](BackEnd/src/routes/meta-whatsapp) |
| Wazzup | Select a channel for the shared inbox, import history and handle attachments and message updates. | [Wazzup adapter](BackEnd/src/routes/wazzup) |
| Asterisk telephony | Follow live calls, match callers with CRM records and retrieve call history and recordings through a PBX bridge. | [AMI bridge](BackEnd/telephony) · [Call events](BackEnd/src/routes/telephony) |
| Telegram | Connect a company bot, route new leads and exchange private messages and media. | [Bot integration](BackEnd/src/routes/telegram) |

### How Deer handles an uncertain delivery

A timeout can leave the operator unsure whether a customer received a reply. In optional [hybrid mode](BackEnd/Meta/HYBRID.md), Deer keeps AstraCalls as the primary inbox and uses Meta for eligible replies during the customer service window. If Meta returns an error, Deer does **not** automatically resend through a second provider. The operator can check delivery before trying again.

Hybrid mode is off by default. It requires Meta Coexistence and AstraCalls on the same number. WhatsApp calling uses AstraCalls independently of the Meta messaging integration.

## Sales workflow

- **Organize incoming leads.** Configure deal creation, custom fields and pipeline stages for each workspace.
- **Plan the follow-up.** Assign tasks, track activities and review sales and team reports.
- **Reach a selected audience.** Prepare campaigns and process deliveries in a background worker.
- **Review activity with AI.** With a model configured, the [analysis worker](BackEnd/src/routes/ai) can produce summaries, follow-up tasks and email drafts.
- **Manage access.** Invite teammates, assign roles and review the audit log.

## Run the demo

Use Node.js 22.12+ and npm. From a fresh checkout, run

```sh
cd FrontEnd
npm ci
npm run dev
```

Open [the English demo](http://127.0.0.1:3000/en#ai-demo) or [the Russian demo](http://127.0.0.1:3000/ru#ai-demo). Move a deal, open a contact and try a simulated conversation. The [embedded demo](FrontEnd/mirror) runs with a local data adapter. It needs no provider credentials, database or PBX.

## Code map

| Directory | Responsibility |
| --- | --- |
| [FrontEnd](FrontEnd) | Next.js, React, TypeScript, browser calling and the [Android companion](FrontEnd/android) |
| [BackEnd](BackEnd) | NestJS API, WebSocket events and [background jobs](BackEnd/src/worker.ts) |
| [BackEnd/prisma](BackEnd/prisma) | PostgreSQL schema and migrations |
| [BackEnd/deploy](BackEnd/deploy) | Docker Compose configuration for the application, PostgreSQL and Redis |

For a connected installation, review the [API environment](BackEnd/.env.example), [web environment](FrontEnd/.env.example) and [Compose settings](BackEnd/deploy/.env.selfhost.example). Set `NEXT_PUBLIC_SUPPORT_EMAIL` before building to replace the example address on the legal pages. External channels require separate accounts or services.

## Maintenance priorities

A useful regression test can be as small as replaying one delivery event twice. The expected result is one message in the right workspace. Other valuable cases include an agent reconnecting during a call and a recording arriving with a missing chunk.

See the [contributor guide](CONTRIBUTING.md) for isolated checks, review expectations and links to the existing fixtures.

## License

Deer CRM source code is available under the [MIT License](LICENSE). Third-party libraries, brand assets and external services retain their respective licenses and terms.
