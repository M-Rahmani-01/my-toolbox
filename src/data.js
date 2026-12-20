// All tools, grouped as shown in the sidebar
export const groups = [
  {
    name: 'Compute',
    tools: [
      { id: 'calculator', icon: 'Calculator', name: 'Calculator', info: 'Standard and scientific calculations.' },
      { id: 'finance', icon: 'ChartColumn', name: 'Finance Tools', info: 'Percentage, GST and EMI.' },
      { id: 'units', icon: 'Ruler', name: 'Unit Converter', info: 'Length, weight, temperature and data.' },
      { id: 'dates', icon: 'Calendar', name: 'Date and Age', info: 'Age and difference between dates.' },
    ],
  },
  {
    name: 'Media and Docs',
    tools: [
      { id: 'pdf', icon: 'FileText', name: 'PDF Pages', info: 'Merge, reorder, rotate and convert images to PDF.' },
      { id: 'pdfedit', icon: 'SquarePen', name: 'Edit PDF', info: 'Change text, add text, highlight, draw, pictures and signatures.' },      { id: 'converter', icon: 'ArrowLeftRight', name: 'Document Converter', info: 'PDF, Word, Excel, CSV, text and images.' },
      { id: 'images', icon: 'Image', name: 'Image Tools', info: 'Convert, resize and compress images.' },
      { id: 'background', icon: 'WandSparkles', name: 'Background Remover', info: 'Make a transparent PNG.' },
      { id: 'passport', icon: 'IdCard', name: 'Passport Photo', info: 'Crop and make a print sheet.' },
    ],
  },
  {
    name: 'Text and Web',
    tools: [
      { id: 'ocr', icon: 'ScanText', name: 'OCR Scanner', info: 'Read text from scanned pages.' },
      { id: 'qr', icon: 'QrCode', name: 'QR Generator', info: 'QR codes for text, links and Wi-Fi.' },
      { id: 'counter', icon: 'SquarePen', name: 'Word Counter', info: 'Count words and characters.' },
      { id: 'password', icon: 'KeyRound', name: 'Password Generator', info: 'Create strong passwords.' },
      { id: 'translator', icon: 'Languages', name: 'Translator', info: 'Translate text and documents.', online: true },
    ],
  },
];

export const tools = groups.flatMap((group) =>
  group.tools.map((tool) => ({ ...tool, group: group.name })),
);
