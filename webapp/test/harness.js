export {mountFeasibility} from '../src/feasibility.js';
export {resetAptgMandalsCacheForTests} from '../src/lib/aptg-coverage.js';
export {resetGwCategoryForTests} from '../src/gw-category.js';
export {resetMandalTilesCacheForTests} from '../src/mandal-tiles.js';
export {resetCropMixLoaderForTests} from '../src/crop-mix.js';
export {app} from '../src/app.js';
export {applyPublicSnapshot,renderDataSourcesHTML,showSettings} from '../src/settings.js';
export {setDraft,siteScenario,persistScenario} from '../src/site-state.js';
export {importSiteRecords,savedAssessment} from '../src/saved-assessments.js';

export {initSearch} from '../src/search.js';
export {load,inflightCount} from '../src/live.js';
export {evaluateSite} from '../src/assessment.js';
export {
  MODEL_85_VERSION,
  DEFAULT_SCORING_MODEL,
  SCORING_MODELS,
  getScoringModel,
  setScoringModel,
  activeModelVersion,
  normaliseScoringModel,
  resetScoringModelOverride,
} from '../src/config/scoring-mode.js';
export {
  loadManifest,
  loadSnapshot,
  loadGridTile,
  snapshotWithFallback,
  snapshotAgeInfo,
  clearSnapshotCache,
} from '../src/live/snapshots.js';
export {extractSiteLiveSnapshots,hydrateLiveFromSnapshots} from '../src/live/site-snapshots.js';
