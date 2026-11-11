import Image from 'next/image';

export default function Brand() {
  return <a className="brand" href="/" aria-label="Forma AI Agent home"><Image className="brand-image" src="/logo.png" alt="Forma AI Agent" width={664} height={668} priority /></a>;
}
