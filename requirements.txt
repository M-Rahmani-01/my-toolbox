MY TOOLBOX — PROJECT REQUIREMENTS

Goal
Build one responsive dashboard for calculations, file conversion, image editing,
PDF editing, OCR, translation and daily utilities. The dashboard and every tool
must adapt to the available space on phones, tablets, laptops and desktops.

Development setup
- Windows, VS Code, PowerShell and a modern browser
- HTML, CSS and JavaScript for the interface and tools
- Node.js LTS, npm and Vite for local development and production builds
- Git and GitHub for version history, Vercel for deployment
- JavaScript packages and build scripts are listed in package.json.

Planned tools
- Calculator: standard and scientific modes, keyboard input, calculation
  history and a visible degree/radian switch.
- File converter: show tested output formats for each selected input.
  - Convert images between PNG, JPEG and WebP.
  - Convert text-based PDF to editable DOCX and render DOCX to PDF.
  - Preview selected Word or PDF tables and export them to Excel or CSV.
  - Convert a selected XLSX sheet to CSV and import CSV into XLSX.
    Test legacy XLS support separately.
  - For scans, extract text with OCR and let the user review it before export.
- Image tools: resize, compress toward a target file size and remove backgrounds.
- PDF editor: merge, reorder, rotate or remove pages, add text annotations
  and combine ordered images into a PDF.
- OCR: extract editable text from images and scanned PDF pages.
- Translator: translate pasted text or text extracted from TXT, DOCX and PDF.
  Preserve paragraph order and allow the reviewed translation to be saved as TXT.
- Daily tools: unit converter, QR generator, date and age calculator,
  percentage/GST/EMI calculators, password generator, word counter
  and passport-photo maker.

Responsive layout and accessibility
- Reflow navigation, controls, previews and results as the window changes size.
- Stack panels on narrow screens and use side-by-side views when space allows.
- Keep labels readable and buttons usable with touch, mouse and keyboard.
  Provide visible keyboard focus and sufficient contrast in both themes.
- Support portrait, landscape and split-screen windows. Keep the page within
  the viewport. Wide tables may scroll horizontally inside their own panels.

User experience and privacy
- Provide tool search, light and dark themes, a file picker and drag-and-drop.
- Explain supported formats and limits before processing. Show progress for
  long jobs, allow cancellation and give clear errors for unsupported inputs.
- Preview results before download. Allow compatible tools to share a result,
  such as sending a cutout to the resizer or reviewed OCR text to the translator.
- Preserve original files and process files on the device where supported.
- Ask before sending text for online translation. Keep the API key on the server.

Testing and release
- Keep sample files outside the project: a photo, transparent PNG, three-page
  PDF, scanned page, TXT, DOCX with a table, XLSX workbook and CSV.
- Reopen exports and verify text, dimensions, transparency, page order or table
  cells as appropriate. Check error messages for empty or unsupported files.
- Test the dashboard and every tool at phone, tablet, laptop and desktop widths.
  Rotate the device, resize the browser and check intermediate widths as well.
  Labels, buttons, previews and results must remain visible and reachable.
- Verify the same workflows on the live Vercel deployment before each release.
