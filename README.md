# Resort Inquiry Agent

A beach resort website with an AI agent behind its inquiry form. This is a demo: the resort, guests and bookings are made up.

## What it does

- A guest asks a question on the website.
- The agent checks which rooms are free, adds up the price, saves the guest's details and writes a reply. If the guest wants to book, it prepares a room hold.
- Simple replies are sent automatically. Bookings, ad renewals and questions the agent can't answer wait for staff. A switch on the staff page makes every reply wait.
- If the agent doesn't know something, it asks staff. When they answer, it writes a new reply.
- It also finds room ads that are about to expire and prepares a better version.

## How it works

`agent.js` sends Gemini the message and a list of 8 tools. Gemini picks a tool, the code runs it and sends the result back, and this repeats until Gemini is done (12 rounds at most).

- The agent has no tool that sends, books or publishes. `server.js` decides what can go out without staff.
- The code adds up prices. A reply with a peso, PHP or dollar amount that isn't listed or quoted is blocked.
- Room availability is checked again when staff approve a hold.

Files: `agent.js` (instructions, tools, loop), `gemini.js` (the request to Google), `server.js` (website, staff page, approvals), `store.js` (demo data, saved in `data/`), `public/site` (website), `public/staff.html` (staff page).

## Connect Gemini

1. Create a free key at https://aistudio.google.com/apikey
2. Copy `.env.example` to `.env` and put the key after `GEMINI_API_KEY=`.

`.env` is ignored by git. Never put the key in the code or show it in a video.

On the free plan, Google can use what you send to improve its products, and people may read it. Use made-up guests only. A real resort should use the paid plan. Google limits how many free requests you can make; see yours at https://aistudio.google.com/rate-limit

## Run it

Needs Node.js 22.9 or newer. There is nothing to install.

```bash
npm start
```

- Website: http://localhost:4100
- Staff page: http://localhost:4100/staff

`npm test` uses a stand-in for Gemini, so it uses none of your free limit.

## Before real use

It runs only on your own computer. Before putting it online, add a staff login, a limit on how many messages one visitor can send, and a proper database. WhatsApp, GoHighLevel, Google Sheets and real ad sites aren't connected. `decide()` in `server.js` is where an approved reply would be sent to them.
