import lockup from './brand/aeontune.svg';

export function BrandHeading({ href }: { href?: string }) {
  const image = <img src={lockup} alt="AeonTune" />;
  return <h1 className="brand-heading">{href ? <a href={href}>{image}</a> : image}</h1>;
}
