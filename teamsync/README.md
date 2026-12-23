[Showcase](../README.md) › **TeamSync**

Overview · [Code](code/) · [How it's built: the technical deep dive](PROJECT-DETAILS.md) · [Planning: the agentic workflow's phase docs](.planning/README.md)

# TeamSync

**Live:** <https://teamsync.23street.com> (signing in needs an access code for the demo, or a team account)

On my resume this is the 23 Street Team Visibility Dashboard. Its GitHub App is named
`teamsync-app`.

TeamSync is a project tracker I built at 23 Street so a small team could see what everyone was
working on, across every project, in one place. Two of us worked in GitHub and in documents; the
two teammates who didn't write code had no easy way to follow that work. TeamSync gave everyone
the same view: projects with activity graphs, todo lists, update threads, a team page and a daily
digest, with GitHub-backed projects showing their repository, issues and changelogs.

It ran on AWS App Runner with MongoDB Atlas and GitHub sign-in, and the team used it internally for
a short time. What I built and how each piece is used: [How it's built: the technical deep dive](PROJECT-DETAILS.md).

This copy runs TeamSync's **access-code demo**, the same demo that runs beside the team app:
- **An access code signs you in.** Each code gets its own copy of a fictional team, built the first
  time someone signs in with it.
- **Fictional data.** A made-up five-person team with sample projects, deep task lists, threads,
  changelogs and months of activity history. Seven sample repos and two public repos, captured as
  snapshots, sit behind the Repo, Inbox and Timeline tabs and Import, and there's a sample memory
  library.
- **Changes are saved, in your copy only,** up to a daily limit per code.
- **No outside calls.** GitHub, email, AI, uploads, the machine API, and account and admin actions
  are turned off, and the screens that need them say so.
- **Marked as a demo.** Its pages show a DEMO label beside the TEAM-SYNC name, and every page is
  marked `noindex`.
- **Rate limited.** Each address gets a set number of requests a minute and a day, and a few
  access-code tries a minute.

## At a glance

![Diagram of TeamSync in one container: team members sign in with GitHub to the team app, which keeps its data in MongoDB, runs the nightly and morning jobs, and sends the digest in the app and by email; demo visitors sign in with an access code, and the team app passes their requests to the demo copy, which runs as its own user with its own database, one copy of the fictional team per code, and no outside services](docs/architecture.svg)

## Access

**The demo** (this copy): an access code signs a visitor in to their own copy of a fictional team.
In the team app, team admins create codes in Settings → Demo access, and can suspend, reactivate or
swap them.

**The team app**: GitHub sign-in, for members of the team's GitHub organization only. A new account
waits for a team admin's approval; the first account becomes the team admin. A team admin can
approve or deny a new account and suspend or reactivate one, and someone who leaves the organization
loses access at their next sign-in. Every member can see and edit every project; only a project's
creator or a team admin can delete it. There are no longer passwords: v1 used them, and v2 replaced
them with GitHub sign-in.

## Screenshots

From the local demo, on fictional data:

![The projects grid](docs/screenshots/01-projects.png)

*The TeamSync projects grid for the fictional demo team, with tags, completion bars, owners and activity sparklines; "Design Tokens" is marked new.*

![A project page with its activity graph](docs/screenshots/02-project-activity-graph.png)

*The Harbor Mobile 2.0 project page with its 90-day activity heartbeat graph, tags, version and completion, on sample data.*

![A project's update thread](docs/screenshots/03-update-thread.png)

*The project's Threads tab with a written update expanded and the team's replies, on fictional data.*

![The daily digest](docs/screenshots/04-daily-digest.png)

*The daily digest of yesterday's written and automatic updates across the followed projects, on sample data.*

![The Team page](docs/screenshots/05-team.png)

*The Team page showing what each fictional teammate is working on today.*

![The notifications drawer](docs/screenshots/06-notifications.png)

*The notifications drawer with the morning digest, a reply, a mention and automatic activity notices, on sample data.*

## How to demo

1. Start the demo (see Run it) and copy the access code it prints. Open the app, enter the code
   under **Access code**, choose **Enter demo**, then **Continue to the demo**.
2. **Projects:** each card has an activity sparkline (7, 90 or 365 days), a completion bar and
   tags. Projects sort by recent activity: "Design Tokens" is marked new, and the quiet "Support
   Triage Playbook" comes last. Switch between grid, table and list views.
3. **A project page** (try Harbor Mobile 2.0):
   - the activity heartbeat graph over the last 90 days
   - **Tasks:** todos with subtodos and nested groups
   - **Overview:** the markdown project brief
   - **Threads:** written updates and automatic activity summaries, with replies
   - tags in the header and the **Changelogs** tab
4. **Team:** who is working on what today.
5. **Digest:** yesterday's threads across the projects you follow.
6. **Notifications:** the bell opens the drawer with mentions, replies and the digest.
7. Change anything: it's saved in your copy. Actions that would reach outside it, such as an
   upload, show a notice instead.
8. **A GitHub-backed project:** open its Repo, Inbox and Timeline tabs, or use **Import** to add
   one of the sample repos.
9. **Memory:** browse the sample memory library.

## Run it

**Requires** [Node.js](https://nodejs.org) 22 or 24 and an internet connection for the first run.
No Docker, database or accounts needed.

From this project's `code/` folder:

| Your system | Run |
|---|---|
| Windows | `.\start.cmd` (PowerShell), `start.cmd`, or double-click |
| macOS / Linux | `./start.sh` (on "permission denied": `chmod +x start.sh` once, or `sh start.sh`) |

**What the script does:**
- Both scripts install with pnpm through corepack (included with Node.js 22 and 24), then start the
  demo.
- The first run downloads the dependencies and a MongoDB server binary, then builds the app, so it
  takes several minutes. Later runs reuse all three; the app is built again only after an update
  (a new Next.js version, a changed lockfile or changed code).
- The demo runs MongoDB in memory, makes one access code and prints it, and serves the app at
  <http://localhost:3000>. Open that address in a browser and sign in with the code. Its copy of the
  fictional team is built the first time you sign in.
- Press `Ctrl+C` in the terminal to stop it. The demo data is rebuilt on every start.

## What's in `code/`

| Path | What it is |
|---|---|
| `src/app/` | Pages and the 91 API routes (Next.js App Router) |
| `src/components/`, `src/hooks/` | The interface: project cards, project page tabs, threads, team page, notification drawer |
| `src/lib/` | Auth, GitHub client and caches, notifications, email, the machine API's access controls |
| `src/models/` | The 21 MongoDB (Mongoose) models |
| `src/jobs/` | The nightly and morning jobs: activity detection, digest, digest-to-git |
| `src/demo/` | The fictional team, the sample repos and memory library, and the seed that builds a code's copy |
| `src/lib/demo*.ts`, `src/lib/front-door.ts` | The demo: access codes, each code's own database, the actions it turns off, and the front door that passes demo sessions to the demo copy |
| `container-start.ts`, `src/lib/container/` | The container's entry: starts the team app and the demo copy as separate users, and the isolation check |
| `server.ts` | The custom Node server (the original deployment) |
| `demo-server.ts` | The local demo start: in-memory MongoDB, one access code, then `server.ts` |
| `Dockerfile` | The production image: the team app and the demo copy in one container |

[Showcase](../README.md) › **TeamSync**
