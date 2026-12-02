/** @module module:Utils */

/**
 * Quotes a value when it contains characters that would break the CSV row.
 * @param {*} value
 * @returns {string}
 */
const escapeCsvValue = (value) => {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/**
 * @function sendCsv
 * @description Serialises rows to CSV and sends them as a file download.
 * @param {object} res - Express response object.
 * @param {string} filename - Name of the downloaded file.
 * @param {string[]} headers - Header row.
 * @param {Array<Array<*>>} rows - Data rows, aligned with the headers.
 * @returns {object} The Express response.
 */
exports.sendCsv = (res, filename, headers, rows) => {
  const csv = [headers, ...rows]
    .map((row) => row.map(escapeCsvValue).join(','))
    .join('\n');

  return res
    .set({
      'Content-Type': 'text/csv',
      'Content-Disposition': `attachment; filename="${filename}"`,
    })
    .status(200)
    .send(`${csv}\n`);
};

/**
 * @function parseCsv
 * @description Parses a simple (unquoted) CSV buffer into header and data rows. Blank lines are skipped.
 * @param {Buffer|string} content
 * @returns {{ headers: string[], rows: string[][] }}
 */
exports.parseCsv = (content) => {
  const [headerLine = '', ...dataLines] = content
    .toString('utf8')
    .split(/\r?\n/)
    .filter((line) => line !== '');

  return {
    headers: headerLine.split(','),
    rows: dataLines.map((line) => line.split(',')),
  };
};
