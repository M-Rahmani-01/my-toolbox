// Line icons from the Lucide library (ISC licence)
import {
  createElement, Copy, Volume2, Download, Highlighter, ImagePlus, MousePointer2, Pencil, PenLine, Square, Type, ArrowLeft, ArrowLeftRight, ArrowRight, Bell, Boxes, Calculator, Calendar,
  ChartColumn, ChevronDown, CircleHelp, Crop, Eraser, FileText, Globe, House, IdCard, Image,
  KeyRound, Languages, Lock, Menu, Plus, QrCode, RotateCw, Ruler, ScanText, Search,
  Settings, SquarePen, SunMoon, Trash2, Undo2, WandSparkles, X, Zap,
} from 'lucide';

const icons = {
  Copy, Volume2, Download, Highlighter, ImagePlus, MousePointer2, Pencil, PenLine, Square, Type, ArrowLeft, ArrowLeftRight, ArrowRight, Bell, Boxes, Calculator, Calendar, ChartColumn,
  ChevronDown, CircleHelp, Crop, Eraser, FileText, Globe, House, IdCard, Image, KeyRound,
  Languages, Lock, Menu, Plus, QrCode, RotateCw, Ruler, ScanText, Search, Settings,
  SquarePen, SunMoon, Trash2, Undo2, WandSparkles, X, Zap,
};

// Returns the icon as SVG text, ready to place inside HTML
export const icon = (name) => createElement(icons[name], { 'aria-hidden': 'true' }).outerHTML;

// Fills every <span data-icon="Name"> written in index.html
export function placeIcons(root = document) {
  root.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = icon(el.dataset.icon)));
}