# Teal Companion

Sends the job on the current page to Teal's Add Job form, for career sites Teal doesn't recognize.

## Install (Chrome)
1. Unzip this folder somewhere you'll keep it.
2. Go to chrome://extensions and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the `teal-companion` folder.
4. Pin it from the puzzle-piece menu.

## Use
On a job page, click the icon (or press Alt+Shift+T). A Teal tab opens with the Add Job
form filled in. Check it and click **Save Job**. The extension never saves for you.

Tip: if it grabs the wrong description, highlight the description on the job page first,
then click the icon. Your highlighted text is used instead.

## What it reads
- Greenhouse and Ashby forms embedded in company sites (via their public job APIs)
- Standard job markup (JSON-LD / microdata): Workday, Lever, SuccessFactors and many others
- A general fallback (page title, "Location" labels, the biggest description block) for everything else
