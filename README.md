# Manual search

Search your own copy of the LEMON and CHARM car repair manuals. Type a car and a question, and get the matching pages plus an answer from a language model running on your PC, with links to its sources.

- **Ask about a car:** "1989 Corolla AE95 front brake rotor part number", "2010 Tacoma 2.7 4WD hub nut torque"
- **Same part, other cars:** see every other model whose manual lists the same number, with links to RockAuto, eBay, PartSouq and Amayama
- **Trouble codes:** factory test steps, bulletins that mention the code, and the parts the tests name
- **Job planner:** book time, steps, torque values, fluids and parts on one printable page

This repository contains code only. It does not include or download any manuals. You need your own copy of the archive, and you are responsible for having the right to use it.

## Set up on Windows

1. Install [Node.js](https://nodejs.org) 22.15 or newer, and [Ollama](https://ollama.com) if you want written answers.
2. Double-click `Start Manual Search.cmd`. The first run asks where your manuals are, then opens the app. It runs at http://127.0.0.1:3100; to use another port, change the number near the top of that file.

## Set up on macOS or Linux

```sh
npm install
npm run setup
npm run build
npm start
```

Then open http://127.0.0.1:3000. For another port, use `PORT=3100 npm start`.

## Set up with Docker

Ollama runs outside the container. On Linux it must listen on the Docker bridge (`OLLAMA_HOST=0.0.0.0`; keep port 11434 closed to your network). On Windows, use the launcher instead: Docker reads Windows drives slowly.

```sh
export ARCHIVE_DIR=/path/to/lemon-manuals
docker compose build
docker compose run --rm app npm run import-vehicles
docker compose up -d
```

## Same-part lookup

This needs a one-time scan of every parts table. It takes one to three hours, can be stopped and continued, and the app works meanwhile:

```sh
npm run index-parts
```

Part numbers come from the CHARM manuals, which cover about 1982 to 2014. LEMON manuals have repair and labor pages but, as far as we have seen, no part numbers.

## Good to know

- **Answers can be wrong.** Open the cited page before you trust a torque value, a service interval or a part number.
- The archive can still be downloading. Missing pages are labeled and picked up later. Run `npm run index-parts` again after the download finishes.
- An 8 GB NVIDIA card or better is recommended. Without one, set `CHAT_MODEL=qwen3.5:2b` or use search only.
- To see eBay prices inside the app, put your own free keys from [developer.ebay.com](https://developer.ebay.com) in `.env.local`. Other sites are plain links, and the app never contacts them.
- The app only listens on this computer and has no login. Do not expose it to the internet.

## How it works

- `src/lib/archive`: reads the archive's MTBL files directly
- `src/lib/vehicles`: works out which car a question is about
- `src/lib/search`: indexes a car on first use (SQLite full-text search), ranks pages, checks answers against their sources
- `src/lib/parts`: parts tables, same-part index, site links, eBay
- `src/lib/dtc.ts`, `src/lib/job.ts`: trouble codes and job planner
- `src/lib/llm`: Ollama, or any OpenAI-compatible server

## Develop

`npm run dev`, `npm test`, `npm run typecheck`, `npm run lint`. `npm run bench` asks the questions in `eval/questions.json` and reports speed and correctness.

Tests use synthetic archives. Never commit manual text, images or the `data/` folder.
