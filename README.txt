# Distwricked website starter

This is a static HTML, CSS and JavaScript starter website with the three agreed core components:
1. Articles
2. Search Engine
3. Database

## Files
- `index.html` — website structure and content
- `style.css` — design and responsive layout
- `script.js` — search, filters, sample records and record detail dialog

## Run it in VS Code
1. Extract this ZIP file.
2. Open the extracted `Distwricked-Website` folder in Visual Studio Code.
3. If Live Server is installed, right-click `index.html` and choose **Open with Live Server**, or click **Go Live**.
4. If Live Server is unavailable, open a terminal in the folder and run:
   - Windows: `py -m http.server 8000`
   - Then visit `http://localhost:8000` in your browser.

## Important data note
The five records in `script.js` are temporary demonstration records. They are not the complete WHO ICD-11 dataset and must not be represented as such. The sample codes should be checked against the exact WHO release before production use. The next development stage is to inspect and import the user's WHO workbook, preserve the source fields and release metadata, and keep WHO classification data separate from original Distwricked editorial articles.

## Current limitations
- No database server or backend is connected.
- Search currently works against the five sample records in the browser.
- Article cards are illustrative previews, not completed medical articles.
- No user accounts, comments, symptom checker, or other standalone product sections are included.
- Google Fonts requires an internet connection; system fonts will be used if unavailable.
