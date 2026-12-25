# TriageDesk

## [Open App](https://onedeltafox.github.io/tent-flow-buddy/)

Browser-local demo: use fictional patients only. Data is not shared between devices.

Build a responsive web app that functions as a visual patient-flow and bed-management whiteboard for a race medical tent.

This is not a medical charting system, EHR, or clinical decision-support tool. Do not add vitals, medications, treatment documentation, diagnoses, or detailed clinical records. The primary goal is to help a charge nurse quickly see:

Who is incoming

Where each patient is located

Which beds are open

What capabilities or specialty staff are available in each pod

Where patients ultimately went when they left the tent

Core design philosophy

The app should feel more like a digital command whiteboard than a hospital dashboard.

The most important part of the screen is the visual representation of the medical tent itself.

Use a clean, high-contrast interface that is easy to read quickly on a laptop or tablet in a busy environment. Avoid unnecessary menus, charts, decorative graphics, or dense information.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/0255f7bd-8adb-4935-a8aa-f3ca6c28aa53).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Browser checks

Install Chromium once with `npx playwright install chromium`, then run `npm run test:e2e`.
The suite starts a separate server on port 8081 and uses isolated browser storage.
It covers desktop, phone, and tablet layouts, modal saves and cancellation, touch
scrolling, long-press movement, invalid destinations, and disposition turnover.
To use installed Microsoft Edge on Windows, set `$env:PLAYWRIGHT_CHANNEL='msedge'`
in PowerShell before running the tests.

Patient tiles use a 450 ms hold before movement starts. A normal tap opens the editor;
moving before the hold completes leaves touch scrolling available. Patient and pod
editors keep changes in a draft until Save and confirm before discarding changes.

A cleaning bed's `CLR` pill on the working board opens a confirmation to mark that bed ready without opening the pod details. Cancel leaves it in Cleaning. The authenticated board confirms the displayed turnover ID through the existing server command; stale attempts require a board refresh. A closed pod stays closed.
