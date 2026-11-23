const data = require('./style-guide-data');
const womenCatalog = data.women.version;

function hasWomenStyle(report) {
 return report.versions?.styleCatalog === womenCatalog;
}

function names(report) {
 const styles = report.profile?.gender === '女' ? data.women.styles : data.rules.styles;
 return styles.map(style => style.label);
}

function index(report) {
 if (report.profile?.gender === '女' && !hasWomenStyle(report)) return null;
 const value = report.personalStyleAudit ? report.personalStyleAudit.index : report.analysis?.details?.styleIndex;
 return Number.isInteger(value) && names(report)[value] ? value : null;
}

module.exports = {womenCatalog, hasWomenStyle, names, index};
