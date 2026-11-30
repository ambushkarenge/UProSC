import type { ComponentType, LazyExoticComponent } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface SubAppComponentProps {
  onClose?: () => void;
}

export type SubAppComponent =
  | ComponentType<SubAppComponentProps>
  | LazyExoticComponent<ComponentType<SubAppComponentProps>>;

export interface SubAppDefinition {
  id: string;
  name: string;
  icon: LucideIcon;
  description: string;
  component: SubAppComponent;
  badge?: string;
  accentClass?: string;
  keywords?: readonly string[];
}
