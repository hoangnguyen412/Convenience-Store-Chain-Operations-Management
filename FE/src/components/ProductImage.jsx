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

export default function ProductImage({ product }) {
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
