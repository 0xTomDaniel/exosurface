# Set up Exo on Pi Roam

From nothing to an Exo that opens in your browser, on a Pi Roam of its own, with your Exocortex. One script does it, step by step: `scripts/exo-setup`. A person or an agent can run it. Only a person can do what is marked **You:**.

**What the right thing looks like:** Exo opens on a page named Home, with Exo's circle on it, on Pi Roam 1.11.0, the version this repository pins (`tools/pi-roam/package.json`) and `install` brings. If you see Pi Roam's Coding screen with a **New page** button, that is an old trial, the branch `prototype/pi-roam-page`. If you are asked for the BB app, that is [the earlier way](release/bb.md). Neither is this Exo.

For a Mac with Apple silicon first. On Linux (x64) Exo only reads files, and does not start at login.

## 1. Ask these at once

An agent gets the repository and runs `look` first (part 2), then asks the person all of these in one message. It needs little more, and need not read the script:

- **It writes only** in `PLACE`, `BACKUPS` and `~/.config/exo-setup`, on a Mac also two files in `~/Library/LaunchAgents`, and in `EXOCORTEX` only when that folder is not there yet, or to add a skill that [could not be fetched before](#a-skill-that-could-not-be-fetched).
- **It wants 4 GB free.** On Linux, Exo then took 1.4 GB, and `install` 10 seconds on a fast connection.

| Question | Setting | If you say nothing |
| --- | --- | --- |
| Do you have an Exocortex, the private folder with your `AGENTS.md` and notes? Where? On Linux, or with `HANDS=no`, Exo finds only the notes that are named to it, file by file: in `AGENTS.md`, or by you when you ask. | `EXOCORTEX` | `~/Exocortex` |
| Is it at a git address and not on this machine yet? Which address? | `EXOCORTEX_FROM` | none |
| Only if you have no Exocortex yet: did somebody you trust give you a source to begin from? Its git address or folder, and the folder in it that holds `new-owner.txt`? See [your own, or somebody else's](#your-own-or-somebody-elses). | `BEGIN_FROM`, `BEGIN_FOLDER` | none |
| Only if you have no Exocortex yet: what is your name, and your time zone, such as `America/Denver`? They go into the new one. | `NAME`, `TIMEZONE` | empty |
| Only on a Mac: may Exo change files and run commands? Read [what the wall holds](#what-the-wall-holds) first. | `HANDS`: `yes` or `no` | `yes` on a Mac, always `no` on Linux |
| May Exo use services on the web, by MCP, such as a web search? Which ones? **What Exo asks goes to that service**, and it can hold words from your notes. [How to name them](#web-services-mcp). | `MCP` | none |
| Where do backups go? Another drive is better. | `BACKUPS` | `~/Exosurface-backups` |
| Which model provider do you have an account with: ChatGPT, Claude, OpenRouter, another, or a server with its own address? | you sign in at step 5 | |

`PLACE` (`~/exosurface-app`) and `PORT` (`43620`) say where Exo itself goes. Change them only if `look` says so: any free port will do, and keep `PLACE` short.

## 2. Get the repository, keep the answers, look

You need `git`. On a Mac, `xcode-select --install` brings it. **You:** press Install in the window that opens.

```sh
git clone https://github.com/0xTomDaniel/exosurface.git ~/exosurface
cd ~/exosurface
```

Put your answers in, and leave out what you have no answer to, and `HANDS` on Linux:

```sh
scripts/exo-setup set EXOCORTEX="$HOME/Exocortex" NAME="Your Name" TIMEZONE=America/Denver HANDS=yes
scripts/exo-setup look
```

They are kept in `~/.config/exo-setup/settings`. Never put a key or a password there.

**It worked when** `look` names nothing as missing. It changes nothing on the machine.

## 3. Install, and the Exocortex

```sh
scripts/exo-setup install
scripts/exo-setup exocortex
```

`install` puts all that Exo needs in `PLACE`, and on a Mac builds the wall and tries it. `exocortex` does one of four things:

- The folder is there: it is used as it is, and nothing is written in it, but for skills that [could not be fetched before](#a-skill-that-could-not-be-fetched).
- It is not there and you gave the address of your own: it is cloned, by your own git and the way it signs in. If that fails, nothing is left behind. **You:** sign git in, for GitHub by `gh auth login` and then `gh auth setup-git`, and run the step again.
- It is not there and you named somebody else's source: you get a new one, of the parts that source's list names.
- None of these: you get a small plain start, an `AGENTS.md` and a notes folder. **You:** write something about yourself in it.

Exo also gets an `AGENTS.md` or `CLAUDE.md` from each folder above the Exocortex, such as your home folder. On a Mac with `HANDS=no` the wall should keep those in your home folder from it; that was not tried.

If your Exocortex is another folder later: `set EXOCORTEX=FOLDER`, `stop`, `start`. Home and each surface that worked in the old one then work in the new one; a surface you put elsewhere stays there.

An Exocortex is yours and private. Nothing of it belongs in this repository.

**It worked when** both end without an error and your Exocortex folder holds an `AGENTS.md`.

### Your own, or somebody else's

- **Your own Exocortex at a git address** is `EXOCORTEX_FROM`. All of it comes, with its history, and it stays the same Exocortex.
- **Somebody else's, as a source to begin from,** is `BEGIN_FROM`. You get a new Exocortex, and only what the source's list, [`new-owner.txt`](#offer-a-source), names for a new owner: instructions, skills, first notes. The rest of the source is not copied into it, nor its history, and the command says what stayed behind. `NAME` and `TIMEZONE` are not filled in: **You:** do that in the files that came.

Give one of the two, not both. Git asks for your own sign-in if the address needs one.

```sh
scripts/exo-setup set BEGIN_FROM=https://example.com/someone/source.git BEGIN_FOLDER=template
scripts/exo-setup exocortex
```

**Take a source only from someone you trust.** Skills are instructions that Exo follows, and with `HANDS=yes` it may run what is in them. Read them before you start. A list with a path or a link that leads out of the source, or a skill from elsewhere whose checksum does not fit, is refused, and no Exocortex is made.

#### A skill that could not be fetched

A source can name a skill at another address, one you may have no access to. Then the rest is made, and the step names that skill, its address and what git said, and ends without an error. `check` names it until it is there. Only if nothing at all of the list could be fetched, the step stops and makes nothing.

To add it later: **You:** sign git in, or ask whoever offers the skill for access. Then run `scripts/exo-setup exocortex` again. It fetches what is missing and nothing else, writes over nothing, and a skill of that name that you made yourself stays as it is. If you do not want the skill, take its line out of `.agents/needs.txt` in your Exocortex: the missing ones stand there, each with its address, commit and checksum.

`check` names the skills on your disk and the commands they need that are missing; you install those yourself. Node is not among them on a Mac with `HANDS=yes`: Exo's commands find the one `install` brings, unless you have your own, which goes first. `install` tries that, and says so if they can't run it: then a skill that needs Node needs one of your own. That is no proof that a talk uses a skill: ask Exo to use one by its name.

## 4. Start

```sh
scripts/exo-setup start
```

**You:** open the link it prints, in a browser on this machine. It signs you in as the owner. It works once and for ten minutes, and each new link ends the one before: `scripts/exo-setup link` prints a new one. `check`, `model` and `backup` use the last one up, so each ends with a new one. You need it only while your browser is not signed in.

On Linux, Exo goes on in the background when the command has ended. After a restart of the machine, run `start` again.

On a Mac, Exo now also starts at login. If macOS asks whether it may read a folder, such as Documents or iCloud Drive, **You:** press Allow. If you missed the window: System Settings, Privacy & Security, Files and Folders.

**It worked when** the link opens Exo, on a page named Home, and this prints `200` (with your own `PORT`):

```sh
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:43620/
```

## 5. Sign in to a model

**You:** on Exo's page, in the browser that opened Exo's link, press **Sign in to a model**, choose your provider, and sign in the way it offers. ChatGPT is under OpenAI, Claude under Anthropic. You stay on Exo's page, and then it asks which model. If it names a provider that is not signed in, as when a sign-in ran out, its button leads to that provider's settings in Pi Roam: sign in again there. If the page says instead that an owner needs to sign in, this browser is not signed in as the owner: open a new link, from `scripts/exo-setup link`.

**This sign-in belongs to this Exo alone,** at its own address, `http://127.0.0.1:43620` (with your own `PORT`; `check` names it). If you signed in to ChatGPT or another provider in another Pi Roam on this machine, it does not count here: sign in once more.

**The other way** is Pi Roam's Home, `http://127.0.0.1:43620/?app=pi.home.app`: under **Pick a model provider** choose yours, or **All model providers** for the rest, until it says **Connected**. For a server with its own address, take **Compatible endpoint** there, give its address, its API and its key, and then add its model in that provider's settings, by **Add model**. To come back to Exo, open the address without `?app=pi.home.app`.

**Then choose:** under **Choose a model for Exo** on that page pick a model and how much it thinks, and press **Use this model**. Until then Exo asks no model, and what you ask of it waits. In the terminal, `scripts/exo-setup model` lists them, and `scripts/exo-setup set MODEL=ONE-FROM-THE-LIST THINKING=low`, then `scripts/exo-setup model`, chooses one.

**It worked when** you press Exo's circle, ask for something that only your notes say, and the answer comes on the page. On Linux, or with `HANDS=no`, name the note in your question, by its path in your Exocortex, such as `notes/garden.md`: Exo can't look for it there.

## 6. Switch the backup on, and check

```sh
scripts/exo-setup backup
scripts/exo-setup check
```

**You:** in Pi Roam's **Settings**, open **Backup**, then **Recovery key**, and save the key in a password manager. Without it a restored Exo has your surfaces, but you sign in to your model again. The backup does not hold your Exocortex: back that up yourself.

**It worked when** `check` ends without anything missing. It names the next step for whatever is. Every step may be run again.

## Web services (MCP)

Exo can use MCP servers on the web that you name. **What Exo asks one goes to that service**: the words it searches for, which can hold something from your notes. Two that search the web and read pages, and wanted no account when this was written, are [Exa](https://exa.ai) and [Parallel](https://parallel.ai):

```sh
scripts/exo-setup set MCP="exa=https://mcp.exa.ai/mcp?tools=web_search_exa,web_fetch_exa parallel=https://search.parallel.ai/mcp"
scripts/exo-setup stop
scripts/exo-setup start
scripts/exo-setup check
```

Each is `NAME=ADDRESS`, with a space between two. They are kept with your other answers, so they outlast every start and update. `MCP=` takes all away. While Exo runs, a change of the list, also one that takes a server away, holds only after `scripts/exo-setup stop`, then `start`; until then Exo keeps the servers it was started with, and `check` names them. Servers for this Exo are added by this setting only: asked to add or remove one, Exo changes nothing and says that whoever runs this Pi does that.

**It worked when** `check` says three things for each: that it is set, whether you are signed in, and which tools it has.

- **An address without a secret:** it begins with `https://`. A login, a port, or a part that looks like a key (20 letters or more, with digits) is refused. After a `?` only `tools=NAMES` or `login` is taken, because anything else could be a key.
- **One that wants a sign-in:** `check` says so and gives the page. **You:** open it in the browser that is signed in to this Exo, press **Sign in**, and follow the service. Pi Roam keeps that sign-in; no key goes into the settings.
- **A service that takes only a key** can't be used this way.

## What the wall holds

- **On a Mac with `HANDS=yes`** Exo changes files and runs commands behind a wall. The wall keeps them out of Exo's own folder and any other Pi Roam of yours. **It holds nothing else: Exo's commands can read, change and delete everything else that you can**, your Exocortex included.
- **Exo's commands can change what `check` and `exocortex` read.** Both read the list `.agents/needs.txt` as it stands in your Exocortex now, not as the source brought it, and both run outside the wall, as you. `check` runs `COMMAND --version` for each command in it. `exocortex` fetches the missing skills in it with your git: it holds each line to the same rules as a source's list, and names each address before it fetches. Look at the list first if you are in doubt.
- **In Exo's own folder, `PLACE`,** Exo's commands can read `hands`, `home` and `node`, the Node that Exo brings, and write in `hands/tmp` and `home/Library`. The rest of it is closed to them.
- **What `HANDS=yes` was shown to give is files and commands:** on a Mac with Apple silicon, Exo was reported to write in the Exocortex and to run a command. **Control of app windows is not given by this set-up:** nothing here sets it up or asks macOS for it.
- **The running backup is not behind the wall.** Pi Roam writes it by the same way, so Exo's commands could change or delete it. Keep a copy of the backup folder elsewhere.
- **With `HANDS=no`, and always on Linux,** Exo has no tool to change a file or run a command, nor to list or search files: it reads a file that is named to it. To find things in your Exocortex by itself it needs `HANDS=yes` on a Mac.
- **What it can read then:** on a Mac with `HANDS=no`, your Exocortex and nothing else of your home folder. On Linux, every file that you can read.
- **Notes that lie elsewhere than the folder `EXOCORTEX`,** which is the one with your `AGENTS.md`: `AGENTS.md` must say where, with the whole path. That is enough on a Mac with `HANDS=yes`, unless they lie in a folder the wall holds. On Linux it must name the files themselves. On a Mac with `HANDS=no` it is not enough: Exo can't read them anywhere else in your home folder, also not by a link, so put them into `EXOCORTEX`.
- **Connected services (MCP):** Exo reaches the servers that `MCP` named when it was last started, and no others. Without any, MCP is off in this Pi. It never looks for MCP files of a project or of the machine.
- What Exo reads goes to the model provider you signed in to.

## Later

**Stop and start:** `scripts/exo-setup stop`, then `scripts/exo-setup start`.

**Update:** an update is a stop and a start. **Apply** in Pi Roam is not enough.

```sh
cd ~/exosurface
scripts/exo-setup stop
git pull --ff-only
scripts/exo-setup install
scripts/exo-setup start
scripts/exo-setup check
```

**Restore a backup:** by hand, on a Pi that was never started: [Backing up surfaces](surface-backup.md). Try it once before you need it.

**Another device:** do not open Exo's port to a network. [Tailscale](https://tailscale.com/docs/features/tailscale-serve) shows it to your own devices alone. **You:** install it on both and sign in. If the first command lists port 43620 already, use another number after `--https=` in the second.

```sh
tailscale serve status
tailscale serve --bg --https=43620 http://127.0.0.1:43620
```

**You:** in Pi Roam's **Settings**, open **Public address**, press **Add** under **Host names**, and enter the address it printed, without `https://` and with its port. Then press your account, **Sign in another device**, and open that link there. To end it: `tailscale serve --https=43620 off`.

**Take it away:** this deletes your surfaces and sign-ins. Your Exocortex, the backups and the clone stay.

```sh
scripts/exo-setup stop
rm -r ~/exosurface-app
```

On a Mac, also delete Exo's files in `~/Library/LaunchAgents`: `grep -l exosurface-app ~/Library/LaunchAgents/*.plist` names them.

## Offer a source

For whoever offers one: `new-owner.txt` says what a new owner gets, and stands in one folder of the source, which they name as `BEGIN_FOLDER`. It is plain text. One entry on a line, and `#` begins a comment:

| Line | What the new owner gets |
| --- | --- |
| `file PATH` | that file of the list's own folder, at the same place |
| `skill PATH` | that skill's folder, its path from the source's top, in `.agents/skills/` |
| `git NAME ADDRESS COMMIT SHA256 [PATH]` | a skill from another repository at that full commit, or the folder `PATH` in it, as `.agents/skills/NAME`. The checksum is of `git -c core.autocrlf=false -c tar.umask=0002 archive --format=tar COMMIT` |
| `need COMMAND [LEAST-VERSION]` | nothing: `check` looks for that command, and with a version runs `COMMAND --version`, for 10 seconds at most |

## What was not tried

- **On a Mac, by us:** nothing. An agent on a real Mac with Apple silicon reported that commit `7da4d2eb` installed there, that with `HANDS=yes` Exo wrote in the Exocortex's vault and ran a command, and that signing in with ChatGPT on Pi Roam's Home worked. It did not report on the start at login after a restart, the windows macOS shows, or `HANDS=no`.
- **By an agent that knew only this repository:** done once, on Linux, with an Exocortex that was there. Exo answered from a note, and the answer was still there after a stop and a start. The agent read the script and Pi Roam's documentation too; this page has been mended since where it had to.
- **Signing in to a model:** one real question was answered, on Linux, on Home, from a note named in the question. The provider was an entry in `models.json`, so we did not sign in to a real provider, on Exo's page or on Pi Roam's Home, nor try **Compatible endpoint**. **Sign in to a model** on Exo's page was tried with a made-up provider on Pi Roam's test server. ChatGPT on Pi Roam's Home is reported to work, see above; no other provider is.
- **A source to begin from:** tried on Linux. A pinned skill from a private address was fetched by git's own sign-in; `BEGIN_FROM` itself at a private address was not tried, nor that a talk uses a skill that came. A skill that could not be fetched, and came later, was tried with made-up sources on one machine, not with a real address that refuses.
- **Exo's own Node for its commands, on a Mac:** not tried, neither that they find it nor that the wall lets them run it.
- **Web services:** tried on Linux. Exa and Parallel gave their tools without an account; signing in to one was not tried, nor a question of Exo's to one.
- **The clicks:** they are written from Pi Roam 1.11.0's documentation and code.
- **Under Later:** a restore, Tailscale and taking it away. Stop, start and the update were run on Linux.
