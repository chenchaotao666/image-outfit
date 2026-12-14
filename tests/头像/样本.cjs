const fs = require('node:fs');
const path = require('node:path');

const portraits = [];
for (const [gender, prefix] of [['女', 'female'], ['男', 'male']]) {
  for (let n = 1; n <= 5; n++) {
    const id = prefix + '-face' + (n === 1 ? '' : '-' + n);
    const file = path.join(__dirname, id + '.jpg');
    portraits.push({ id, gender, file, synthetic: n > 1,
      photo: () => 'data:image/jpeg;base64,' + fs.readFileSync(file, 'base64') });
  }
}
module.exports = { portraits };
