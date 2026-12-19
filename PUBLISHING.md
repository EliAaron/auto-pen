# Publishing Auto Pen

How to put a version of the extension into the Chrome Web Store and onto
Firefox Add-ons, with the texts to paste into the forms. Edge users install
from the Chrome Web Store, so there is no third store to deal with.

Both stores change their forms from time to time. The steps below were checked
against the stores' own help pages in December 2026. If a screen looks
different, the fields are still the same ones.

## Before every upload

1. Set the new `version` in `extension/manifest.json` and describe the change in
   `CHANGELOG.md`. A store refuses a version number it has already seen.
2. Run the tests (see `README.md`).
3. Run `python tools/make_package.py`. It writes `dist/auto-pen-<version>.zip`.
   This one file goes to both stores. Do not zip the folder by hand.
4. Commit and push, so that the links in the listings show the same version.

The links used in the listings only work once the repository is public under
the name `auto-pen` and these files are pushed:

- Homepage: `https://github.com/EliAaron/auto-pen`
- Support: `https://github.com/EliAaron/auto-pen/issues`
- Privacy policy: `https://github.com/EliAaron/auto-pen/blob/main/PRIVACY.md`

## Chrome Web Store

### Once: the developer account

1. Go to <https://chrome.google.com/webstore/devconsole> and sign in with the
   Google account you want to publish from. The email of that account cannot
   be changed later, and Google sends review results to it. Many people use an
   address kept only for this.
2. Accept the developer agreement and pay the one-time registration fee (5 US
   dollars).
3. On the **Account** page, fill in the publisher name (shown as "Offered by")
   and verify the contact email. Turn on the email notifications there.

A new account may have two published extensions at most; that is enough here.

### The first version

1. Click **Add new item**, choose `dist/auto-pen-<version>.zip`, click **Upload**.
2. **Store listing** tab:
   - Description: the text under "Long description" below.
   - Category: **Tools** (under Productivity). Language: English.
   - Store icon: `extension/icons/icon-128.png`.
   - Screenshots: the four `store/screenshot-*.png` files, in their numbered order.
   - Small promo tile: `store/promo-small-440x280.png`.
   - Homepage URL and Support URL: the links above.
3. **Privacy** tab:
   - Single purpose: the text under "Single purpose" below.
   - Permission justification: one box per permission, texts below.
   - Remote code: **No, I am not using remote code**.
   - Data usage: tick none of the data types, then tick the three statements
     that certify how data is handled.
   - Privacy policy URL: the link above.
4. **Distribution** tab: Free, Public, all regions.
5. **Test instructions** tab: the text under "Notes for the reviewer" below.
6. Click **Submit for review**. In the dialog you can untick automatic
   publishing if you want to press Publish yourself after the review; you then
   have 30 days to do it.

Google says most reviews take a few days and some a few weeks. This one is
likely to be on the slow side, because the account is new and the extension
asks for access to all websites. The result comes by email. If it is rejected,
the email says which rule; fix that, upload again, resubmit.

What cost time at the first submission (2.9, December 2026):

- The account settings ask for a trader declaration (non-trader for a private
  person) and a public contact email, which must be verified before anything
  can be submitted. The publisher name defaults to the account's email address.
- **Save draft** once lost a whole filled-in Store listing. Save after every
  few fields and reload the page to see that they stayed.
- The Homepage URL and Support URL fields did not keep their values. They are
  optional and were left empty.
- The test instructions box takes 500 characters.
- The warning about broad host permissions appears twice and is expected.

### A later version

Open the item in the dashboard, **Package** tab, **Upload new package**, choose
the new zip, check the other tabs, **Submit for review**.

## Firefox Add-ons

### Once: the account

Go to <https://addons.mozilla.org/developers/> and log in with a Mozilla
account (or register one). There is no fee.

### The first version

1. Click **Submit a New Add-on** (or **Submit Your First Add-on**).
2. How to distribute: **On this site**.
3. Upload `dist/auto-pen-<version>.zip`. The automatic check runs. Two warnings
   are expected and do not block anything: one says `service_worker` is
   ignored by Firefox, one is about Firefox for Android.
4. Compatibility: tick **Firefox** only. Leave **Firefox for Android**
   unticked: the extension needs the right-click menu, which Android lacks.
5. "Do you need to submit source code?": **No**. The code is not minified,
   bundled or generated; the package is the source.
6. Describe the add-on:
   - Name: `Auto Pen: Signature Autofill`
   - Add-on URL: `auto-pen`
   - Summary: the text under "Summary" below.
   - Description: the text under "Long description" below.
   - Experimental: no. Requires payment: no.
   - Categories: none fits; tick **My add-on doesn't fit into any of the
     categories** (there is no "Other").
   - Support email: yours. Support website: the Support link above.
   - License: **MIT License**.
   - Privacy policy: tick that the add-on has one and paste the text of
     `PRIVACY.md`.
   - Notes for reviewers: the text under "Notes for the reviewer" below.
7. **Submit Version**.
8. Afterwards, on the add-on's page in the Developer Hub: **Edit Product
   Page**, **Images**, **Edit**. Upload `extension/icons/icon-128.png` as the
   add-on icon (Mozilla does not take it from the package and shows a green
   puzzle piece until then) and the four screenshots from `store/` with a
   caption each:
   - On a website: right-click the pad and choose a signature
   - Your saved signatures
   - Add a signature from a photo or scan
   - Test pad: see how a signature will be drawn

Mozilla signs the file after the automatic checks, and the add-on is then
listed. A person may review it later and write to you if something has to
change.

The first submission went this way (December 2026): accept both boxes of the
distribution agreement, choose **On this site**, upload, tick Firefox only,
fill in the description form, and only then comes the source code question.
The add-on address is `auto-pen`
(<https://addons.mozilla.org/firefox/addon/auto-pen/>). The privacy policy box
may show the `**` of `PRIVACY.md` as plain text; check the public page.

The add-on id is `auto-pen@eliaaron.github.io` (in the manifest). It cannot be
changed after the first upload.

### A later version

Developer Hub, **My Add-ons**, Auto Pen, **Upload New Version**, choose the new
zip, answer the source code question with No again, add release notes (the
changelog entry), submit.

## Texts for the listings

### Short description

Chrome takes this from the manifest (`description`). It is here for reference.

> Save your handwritten signature once, then draw it automatically on any online signature pad with a right-click or a hotkey.

### Summary (Firefox, at most 250 characters)

> Save your handwritten signature once, then draw it on any online signature pad with a right-click or a hotkey. Draw it, import it from a photo or scan, or record it while signing. Everything stays on your computer.

### Long description

```
Auto Pen saves your handwritten signature once and draws it for you on signature pads on websites: delivery confirmations, online forms, documents you sign in the browser.

HOW IT WORKS
1. Add your signature. Draw it with the mouse, touchpad or pen, import it from a photo or scan, or record it while you sign on a real page.
2. On a page with a signature pad, right-click the pad and choose your signature, or press Alt+Shift+S.
3. Auto Pen draws it stroke by stroke, the way a pen would. You look at it and press the site's own confirm button yourself. Auto Pen never confirms or submits anything for you.

FEATURES
- Several named signatures, one of them the default.
- Import from an image: the scan is traced into pen strokes in writing order, left to right or right to left. A preview shows the pen path, and you can correct the order.
- A test pad that shows how a signature will be drawn.
- A backup file, to keep your signatures safe or move them to another computer.
- Works with signature pads inside frames.
- Shortcuts you can change.

PRIVACY
Everything stays on your computer, in the browser's local storage. Auto Pen makes no network requests and has no account, no analytics and no ads. It asks for access to all sites only because a signature pad can be on any page, and it acts only when you tell it to.

GOOD TO KNOW
Auto Pen draws a picture of your signature, the same result as signing with the mouse. It is not a digital certificate or an electronic ID, and a service that requires a live or biometric signature may not accept it. Use it only for your own signature.

Open source: https://github.com/EliAaron/auto-pen
```

### Single purpose (Chrome)

> Draws the user's own saved handwritten signature on the signature pad of a web page when the user asks for it from the right-click menu or with a keyboard shortcut.

### Permission justifications (Chrome)

**contextMenus**

> Adds the right-click menu entries "Draw: (signature name)", "Record new signature" and "Manage signatures". They are the main way the user starts the extension on a page.

**storage**

> Keeps the user's saved signatures (as pen strokes), the choice of default signature and one setting in chrome.storage.local on the user's device. Nothing is synced or sent anywhere.

**scripting**

> A tab that was already open when the extension was installed or updated has no content script yet. When the user picks a menu entry or presses the shortcut in such a tab, the extension injects its own two packaged files (replay.js and content.js) with chrome.scripting.executeScript and then draws. Only files from the package are injected, never remote or generated code.

**Host permission (all sites)**

> A signature pad can be on any website (delivery services, forms, document signing), often inside a frame from another domain, so the sites cannot be listed in advance. The content script has to be on the page before the user right-clicks: it notes which pad was clicked, and it stops the right-click itself from leaving a mark on the pad. When the user then chooses a signature, it draws that signature on the pad with pointer events. It acts only on the user's command and does not read, collect or send page content.

### Notes for the reviewer (both stores)

```
No account or login is needed.

To test:
1. Click the toolbar icon. The Manage page opens. In the tab "Draw new signature", draw something, give it a name and press "Save signature".
2. Open https://szimek.github.io/signature_pad/ (a public demo of a common signature pad library).
3. Right-click the pad and choose "Draw: <the name>", or press Alt+Shift+S. The saved signature is drawn on the pad.
4. Optional: right-click the pad and choose "Record new signature", sign on the pad, press Save in the bar at the top.

The extension makes no network requests and contains no remote, minified or generated code. The package is the source; there is no build step. Source: https://github.com/EliAaron/auto-pen

The content script runs on all sites because a signature pad can be on any page. It only acts when the user picks a menu entry or presses a shortcut, and it never clicks a site's confirm or submit button.
```

Chrome's box takes 500 characters at most, so there use this shorter text:

```
No login needed.
1. Click the toolbar icon. On the Manage page, tab "Draw new signature": draw something, name it, press "Save signature".
2. Open https://szimek.github.io/signature_pad/ (a public signature pad demo).
3. Right-click the pad and choose "Draw: <name>", or press Alt+Shift+S. The signature is drawn on the pad.

No network requests, no remote or minified code. It acts only on the user's command and never clicks a site's confirm button. Source: https://github.com/EliAaron/auto-pen
```

## Pictures

The screenshots and the promo tile in `store/` are rendered by
`python tools/make_store_images.py` from the extension's real pages. Run it
again after the Manage page changes. The signatures in them are computed
scribbles: never use a real signature in a store picture.
