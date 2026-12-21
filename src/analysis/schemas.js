/**
 * Runtime schema notes for the deterministic calibration result objects.
 * The project currently uses JavaScript, so these JSDoc types document the
 * stable boundary without adding a TypeScript build step.
 */

/**
 * @typedef {Object} Evidence
 * @property {'Verified'|'Estimate'|'Assumption'|'Unknown'} status
 * @property {string} confidenceLevel
 * @property {number} sampleSize
 * @property {number} dataCompleteness
 * @property {string[]} supportingIssueKeys
 * @property {string[]} limitations
 */

/**
 * @typedef {Object} CalibrationClaim
 * @property {*} value
 * @property {Evidence} evidence
 */

/**
 * @typedef {Object} CalibrationResult
 * @property {'1.0'} schemaVersion
 * @property {'historical-calibration'} resultType
 * @property {Object} time
 * @property {Object} individualTimeCalibration
 * @property {Object} roleCalibration Optional role/work-category evidence.
 * @property {Object} storyPoints
 * @property {Object|null} individualIssueFeedback
 * @property {Object|null} currentWorkRisk
 * @property {Object|null} sprintEstimationRisk Compatibility alias for currentWorkRisk.
 */

const CALIBRATION_SCHEMA_VERSION = '1.0';

module.exports = {
  CALIBRATION_SCHEMA_VERSION,
};
