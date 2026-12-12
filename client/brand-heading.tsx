import lockup from './brand/aeontune.svg';

export function BrandHeading() {
  return (
    <h1 className="brand-heading">
      <img src={lockup} alt="AeonTune" />
    </h1>
  );
}
