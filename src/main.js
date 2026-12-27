/* Lampada: entry point. The code is in src/, "npm run build" generates main.js. */
import { NoteIndex } from './note-index.js';
import { LampadaPlugin, mergeData } from './plugin.js';
import { BibleSettingTab } from './settings.js';
import { norm, plainText, sentenceEnds, splitSentences, alignSentences, jwTokenText, jwlMarker, parseNoteFile, formatNoteBlock, noteFreeText, jwTokenCount, splitJwTokens, refFromCodes, jwLibraryUrl, cleanSnippet, parseChapterMarkdown, parseVerseList, compressVerses, extractBlock, parseOutline } from './text.js';
import { JwlImporter } from './jwl-import.js';
import { updateNotes } from './jwl-import.js';
import { JwlExporter, zipFiles, crc32, parseJwlBlocks, sameNoteTitle, writeBookmarks, writeTags } from './jwl-export.js';
import { unzipEntries, buildJwlPlan, jwlTag, formatIssue, jwlNoteBlock, langOfMeps, mepsOf } from './jwl-formats.js';
import { BibleData } from './bible-data.js';
import { convertBibleEpub, noRuby } from './bible-epub.js';
import { dayTextIn, docParagraphText, docParList, findDocLabel, issueYears, jwPubUrl, mergeIssues, LibraryData, citedParsIn, pageAt, parseMeetingHtml, pubRef, studyWeeks, weekFromNumbers, monthStart, weekStartFromLabel } from './library-data.js';
import { epubExtras } from './epub-extra.js';
import { convertPubEpub, parseSymbol, refRange } from './library-epub.js';

export default LampadaPlugin;
// For the automated tests (test/).
import { highlightParts, wordKey, SourceList, askAboutSources, guidePars, leadText, parseGuide, parsePresets, splitCited, suggestComments } from './study.js';
import { BibleView } from './bible-view.js';
import { IndexBuilder, IndexReader, notePars, paragraphsOf, stem, terms } from './search.js';
import { LibrarySearch, askLibrary, chatGroup, listChats, saveChat, sourceLabel } from './library-chat.js';
import { LampadaView } from './shell.js';
import { ScrabbEditModal } from './scrabb-modals.js';
import { routeStops } from './scrabb-geo.js';
import { graphStep, nearby } from './scrabb-graph.js';
import { scrabbApprox, scrabbCoord, scrabbDate } from './scrabb-data.js';
import { perspicaciaFinder, parseMapIndex, placeEntries, mapImages, parsePositions, placeList, listNames, parseNameIndex, gridOf, labelTexts, findLabel, guessGrids, groupPlaces, loadMaps } from './maps.js';
import { parseOpenBible, chapterVerses, matchByVerses, georeference, distanceKm, routeStats, routePoints, climb, routeToList, routeFromList, parsePoint, placesInText, parseModern, continentOf, countryFinder, wikidataFacts, modernExtra } from './maps-geo.js';
import { LibraryView } from './library-view.js';
import { fileAt, fileMeta, fileSrc, folderFiles, linkDest, mdFiles, readFile, scanHidden, subfolders } from './file.js';
import * as i18n from './i18n.js';
import { dataDir, langRoot } from './constants.js';
import { markedParts } from './quotes.js';
import { cmpVersion, newsBetween, olderNews, showTogether } from './whats-new.js';
import { updateWebViewer } from './web.js';
import { findWords, mapRange, sentences } from './highlight-languages.js';
export const _test = { wordKey, highlightParts, sourceLabel, norm, NoteIndex, markedParts, docParagraphText, docParList, mapRange, findWords, sentences, mergeData, citedParsIn, perspicaciaFinder, olderNews, pageAt, pubRef, parseMapIndex, placeEntries, mapImages, parsePositions, placeList, listNames, parseNameIndex, gridOf, labelTexts, findLabel, guessGrids, groupPlaces, loadMaps, parseOpenBible, chapterVerses, matchByVerses, georeference, distanceKm, routeStats, routePoints, climb, routeToList, routeFromList, parsePoint, placesInText, parseModern, continentOf, countryFinder, wikidataFacts, modernExtra, updateWebViewer, sentenceEnds, splitSentences, alignSentences, ScrabbEditModal, routeStops, graphStep, nearby, scrabbApprox, scrabbCoord, scrabbDate, parseOutline, newsBetween, cmpVersion, showTogether, langOfMeps, mepsOf, i18n, dataDir, langRoot, epubExtras, LibraryData, issueYears, jwPubUrl, mergeIssues, findDocLabel, parseMeetingHtml, weekStartFromLabel, studyWeeks, weekFromNumbers, monthStart, plainText, dayTextIn, scanHidden, fileAt, folderFiles, subfolders, mdFiles, readFile, fileMeta, linkDest, fileSrc, LampadaView, IndexBuilder, IndexReader, notePars, paragraphsOf, stem, terms, LibrarySearch, askLibrary, chatGroup, listChats, saveChat, BibleView, LibraryView, SourceList, askAboutSources, splitCited, guidePars, leadText, parseGuide, parsePresets, suggestComments, BibleSettingTab, jwTokenText, jwlMarker, parseNoteFile, formatNoteBlock, noteFreeText, JwlImporter, JwlExporter, zipFiles, crc32, parseJwlBlocks, sameNoteTitle, updateNotes, writeBookmarks, writeTags, jwTokenCount, splitJwTokens, unzipEntries, buildJwlPlan, jwlTag, formatIssue, jwlNoteBlock, refFromCodes, jwLibraryUrl, cleanSnippet, parseChapterMarkdown, parseVerseList, compressVerses, extractBlock, BibleData, convertBibleEpub, convertPubEpub, noRuby, parseSymbol, refRange };
