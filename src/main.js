/* Lampada: punto di ingresso. Il codice è in src/, "npm run build" genera main.js. */
import { NoteIndex } from './indice-note.js';
import { LampadaPlugin, mergeData } from './plugin.js';
import { BibleSettingTab } from './impostazioni.js';
import { sentenceEnds, splitSentences, alignSentences, jwTokenText, jwlMarker, parseNoteFile, formatNoteBlock, noteFreeText, jwTokenCount, splitJwTokens, refFromCodes, jwLibraryUrl, cleanSnippet, parseChapterMarkdown, parseVerseList, compressVerses, extractBlock, parseOutline } from './testo.js';
import { JwlImporter } from './jwl-importa.js';
import { JwlExporter, zipFiles, crc32, parseJwlBlocks, sameNoteTitle } from './jwl-esporta.js';
import { unzipEntries, buildJwlPlan, jwlTag, formatIssue, jwlNoteBlock, langOfMeps, mepsOf } from './jwl-formati.js';
import { BibleData } from './bibbia-dati.js';
import { convertBibleEpub } from './bibbia-epub.js';
import { dayTextIn, docParagraphText, docParList, findDocLabel, issueYears, jwPubUrl, mergeIssues, LibraryData, citedParsIn, pageAt, parseMeetingHtml, pubRef, weekStartFromLabel } from './biblioteca-dati.js';
import { epubExtras } from './epub-extra.js';
import { convertPubEpub, parseSymbol, refRange } from './biblioteca-epub.js';

export default LampadaPlugin;
// Per le prove automatiche (test/).
import { SourceList, askAboutSources, guidePars, leadText, parseGuide, parsePresets, splitCited, suggestComments } from './studio.js';
import { BibleView } from './bibbia-vista.js';
import { IndexBuilder, IndexReader, notePars, paragraphsOf, stem, terms } from './ricerca.js';
import { LibrarySearch, askLibrary, chatGroup, listChats, saveChat } from './chat-biblioteca.js';
import { LampadaView } from './guscio.js';
import { ScrabbEditModal } from './scrabb-vista.js';
import { scrabbApprox, scrabbCoord, scrabbDate } from './scrabb-dati.js';
import { perspicaciaFinder, parseMapIndex, placeEntries, mapImages, parsePositions, placeList, listNames, parseNameIndex, gridOf, labelTexts, findLabel, guessGrids, groupPlaces, loadMaps } from './cartine.js';
import { parseOpenBible, chapterVerses, matchByVerses, georeference, distanceKm, routeStats, routePoints, climb, routeToList, routeFromList, parsePoint, placesInText, parseModern, continentOf, countryFinder, wikidataFacts, modernExtra } from './cartine-geo.js';
import { LibraryView } from './biblioteca-vista.js';
import { fileAt, fileMeta, fileSrc, folderFiles, linkDest, mdFiles, readFile, scanHidden, subfolders } from './file.js';
import * as lingua from './lingua.js';
import { dataDir, langRoot } from './costanti.js';
import { markedParts } from './citazioni.js';
import { cmpVersion, newsBetween, olderNews, showTogether } from './novita.js';
import { updateWebViewer } from './web.js';
import { findWords, mapRange, sentences } from './evidenziazioni-lingue.js';
export const _test = { NoteIndex, markedParts, docParagraphText, docParList, mapRange, findWords, sentences, mergeData, citedParsIn, perspicaciaFinder, olderNews, pageAt, pubRef, parseMapIndex, placeEntries, mapImages, parsePositions, placeList, listNames, parseNameIndex, gridOf, labelTexts, findLabel, guessGrids, groupPlaces, loadMaps, parseOpenBible, chapterVerses, matchByVerses, georeference, distanceKm, routeStats, routePoints, climb, routeToList, routeFromList, parsePoint, placesInText, parseModern, continentOf, countryFinder, wikidataFacts, modernExtra, updateWebViewer, sentenceEnds, splitSentences, alignSentences, ScrabbEditModal, scrabbApprox, scrabbCoord, scrabbDate, parseOutline, newsBetween, cmpVersion, showTogether, langOfMeps, mepsOf, lingua, dataDir, langRoot, epubExtras, LibraryData, issueYears, jwPubUrl, mergeIssues, findDocLabel, parseMeetingHtml, weekStartFromLabel, dayTextIn, scanHidden, fileAt, folderFiles, subfolders, mdFiles, readFile, fileMeta, linkDest, fileSrc, LampadaView, IndexBuilder, IndexReader, notePars, paragraphsOf, stem, terms, LibrarySearch, askLibrary, chatGroup, listChats, saveChat, BibleView, LibraryView, SourceList, askAboutSources, splitCited, guidePars, leadText, parseGuide, parsePresets, suggestComments, BibleSettingTab, jwTokenText, jwlMarker, parseNoteFile, formatNoteBlock, noteFreeText, JwlImporter, JwlExporter, zipFiles, crc32, parseJwlBlocks, sameNoteTitle, jwTokenCount, splitJwTokens, unzipEntries, buildJwlPlan, jwlTag, formatIssue, jwlNoteBlock, refFromCodes, jwLibraryUrl, cleanSnippet, parseChapterMarkdown, parseVerseList, compressVerses, extractBlock, BibleData, convertBibleEpub, convertPubEpub, parseSymbol, refRange };
