import { worldLandPath } from './worldLand';

export default function LandLayer({ width, height, className }: { width: number; height: number; className: string }) {
  return <path data-testid="world-land" className={className} d={worldLandPath(width, height)} fillRule="evenodd" />;
}
