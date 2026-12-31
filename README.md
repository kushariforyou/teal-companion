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
- Phenom career sites (e.g. jobs.bell.ca): the job data built into the page
- Quarksup job boards (candidate.quarksup.net): title, company, location and description from the page
- Gem job boards (jobs.gem.com): the company from the board name, plus title, location and description from Gem's public job API
- Taleo career sections (e.g. humber.taleo.net): Taleo's own title, requisition number, location and description fields
- Standard job markup (JSON-LD / microdata): Workday, Lever, SuccessFactors and many others
- A general fallback (page title, "Location" labels, the biggest description block) for everything else

## Changelog

**1.1.5**
- Added Quarksup job boards (candidate.quarksup.net): title, company, location and description are read from the page itself (it has a generic "Candidate" page title and no structured data).

**1.1.4**
- Company names no longer keep a careers-site suffix: "AnswerNet Opportunities" is now "AnswerNet" (same for "... Careers", "... Jobs" and similar).
- UKG Pro / UltiPro job pages are now named as such.

**1.1.3**
- Added Gem job boards (jobs.gem.com). The company was being read as "gem" from the web address; it now comes from the board name, spelled the way the page writes it (e.g. JetZero), and the title, office location and description come from Gem's job API.

**1.1.2**
- Added Taleo career sections. The title now comes from Taleo's job title field (with the requisition number) instead of the page's "Main menu" heading, the company is the organization's full name as the page uses it (e.g. Humber Polytechnic) rather than a department code from the tab title, and the location and description come from Taleo's own fields.

**1.1.1**
- Fixed descriptions showing raw HTML tags (like `<div>` and `<span style=...>`) on sites that store the description HTML-escaped in their schema.org data, such as applytojobs.ca. Escaped HTML from any source is now decoded before it goes into Teal.

**1.1.0**
- Added Phenom career sites (title, company, location and description from the page's own data).
- Fixed a crash on pages where a "description" element is an SVG graphic, which stopped the extension reading the page at all.

**1.0.0**
- First release.
