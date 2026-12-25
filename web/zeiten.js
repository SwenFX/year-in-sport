// Gemeinsamer Zeitplan für Bild (szene.js) und Ton (musik.mjs): 120 BPM, 8 Takte = 16 s, Landungen auf dem Beat.
import { REISEN } from './plan.js';  // schreibt jahr.py: Anzahl der Reisen (0 bis 4)
const REISEZEIT = [[], [[1.5, 7.2]], [[1, 3.7], [4.5, 7.3]], [[1, 2.7], [3.5, 5.1], [6, 7.4]], [[1, 2.4], [3, 4.4], [5, 5.95], [6.5, 7.45]]];
export const HEIM = REISEN;  // Index der Heimat in HALT, danach kommt das Highlight
export const HALT = [...REISEZEIT[REISEN], [REISEN ? 8 : 1.5, 10.4], [11, 13]];
export const T = { drop: 8, summe: 10, hl: 10.4, rollen: 10.8, funken: 12, globus: 13.9, namen: 14.05, zurueck: 15.25, ende: 16 };
