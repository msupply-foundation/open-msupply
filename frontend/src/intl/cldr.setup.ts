/*
 * Vitest setup: every language's CLDR data resident before a test runs. The
 * app loads a language's data with its dictionary (changeLanguage); a test
 * switches languages with setLocale alone, and would otherwise format French
 * from the English data it falls back to.
 */
import { loadAllCldrData } from './cldr';

await loadAllCldrData();
