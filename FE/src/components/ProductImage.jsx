import {API_BASE_URL} from '../utils/api';
// Each sheet contains five brands across and five product families down.
// The crop includes the natural shadows around each pack.
const centers = [
  [48, 125, 200, 275, 350],
  [45, 123, 202, 280, 357],
];
const families = [
  ['Tea', 45, 91],
  ['Rice bowl', 129, 68],
  ['Crackers', 208, 81],
  ['Soap', 285, 68],
  ['Pepper', 358, 82],
  ['Tissues', 39, 75],
  ['Milk', 120, 82],
  ['Bread', 210, 94],
  ['Dumplings', 292, 72],
  ['Apples', 364, 70],
];
const brands = ['Lotus', 'Meadow', 'Harbor', 'Elm', 'Sunrise'];

// Alternate packaging on sheet C, indexed by family and flavour, shared by singles and bundles.
const variants = {
  0: [null, 15, 16, 17],
  1: [null, 2, 0, 1],
  2: [null, 5, 6, 3],
  3: [null, null, 7, 13],
  4: [null, 9, 4, 14],
  8: [10, 11, null, 12],
  9: [null, 18, 19],
  20: [null, 20, 21, 22],
  29: [null, 23, 24],
};
export default function ProductImage({ product }) {
  if(product.photo)return <span className="pack"><img alt="" style={{width:'100%',height:'100%',objectFit:'contain'}} src={product.photo.startsWith('/media/')?API_BASE_URL+product.photo:product.photo}/></span>;
  const cell = product.image_cell;
  if (Number.isInteger(cell) && cell >= 0 && cell < 50) {
    const number = Number(product.sku?.match(/^SKU-(\d{4})$/)?.[1]) - 1;
    const extra = Math.floor(number / 8) === cell ? variants[cell]?.[Math.floor((number % 8) / 2)] : null;
    if (extra != null) {
      const x = [59, 155, 249, 343, 441][extra % 5];
      const [y, h] = [
        [54, 108],
        [161, 96],
        [257, 96],
        [357, 100],
        [456, 88],
      ][Math.floor(extra / 5)];
      const w = 92,
        scale = 100 / Math.max(w, h);
      return (
        <span className="pack" aria-hidden="true">
          <span
            style={{
              width: w * scale + '%',
              height: h * scale + '%',
              backgroundImage: 'url(/vn-c.png)',
              backgroundSize: 50000 / w + '% ' + 50000 / h + '%',
              backgroundPosition:
                ((x - w / 2) * 100) / (500 - w) + '% ' + ((y - h / 2) * 100) / (500 - h) + '%',
            }}
          />
        </span>
      );
    }
    const row = Math.floor((cell % 25) / 5);
    const col = cell % 5;
    // Coordinates in a 500px reference frame keep shadows inside the tile.
    const second = cell >= 25;
    const x = (second ? [52, 151, 249, 347, 447] : [56, 153, 250, 346, 443])[col];
    const [y, height] = (
      second
        ? [
            [60, 96],
            [161, 90],
            [261, 110],
            [362, 86],
            [452, 94],
          ]
        : [
            [53, 103],
            [160, 106],
            [266, 98],
            [362, 84],
            [453, 92],
          ]
    )[row];
    const width = cell === 37 ? 88 : second ? 98 : 94;
    const scale = 100 / Math.max(width, height);
    return (
      <span className="pack" aria-hidden="true">
        <span
          style={{
            width: width * scale + '%',
            height: height * scale + '%',
            backgroundImage: 'url(/vn-' + (second ? 'b' : 'a') + '.png)',
            backgroundSize: 50000 / width + '% ' + 50000 / height + '%',
            backgroundPosition:
              ((x - width / 2) * 100) / (500 - width) +
              '% ' +
              ((y - height / 2) * 100) / (500 - height) +
              '%',
          }}
        />
      </span>
    );
  }
  const family = families.findIndex(([name]) => product.name.toLowerCase().includes(name.toLowerCase()));
  const brand = brands.findIndex((name) => product.name.startsWith(name + ' '));
  if (family < 0 || brand < 0)
    return (
      <span aria-hidden="true" className="pack missing">
        {product.name.slice(0, 2)}
      </span>
    );
  const sheet = family < 5 ? 0 : 1;
  const [, y, height] = families[family];
  const width = sheet ? 77 : 74;
  const size = Math.max(height, width);
  const x = centers[sheet][brand];
  const style = {
    width: (width / size) * 100 + '%',
    height: (height / size) * 100 + '%',
    backgroundImage: 'url(/catalog-' + (sheet ? 'b' : 'a') + '.png)',
    backgroundSize: 40000 / width + '% ' + 40000 / height + '%',
    backgroundPosition:
      ((x - width / 2) / (400 - width)) * 100 + '% ' + ((y - height / 2) / (400 - height)) * 100 + '%',
  };
  return (
    <span className="pack" aria-hidden="true">
      <span style={style} />
    </span>
  );
}
