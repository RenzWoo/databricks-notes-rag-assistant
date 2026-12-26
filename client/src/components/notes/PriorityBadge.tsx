import { Badge } from '@databricks/appkit-ui/react';
import type { Priority } from '../../../../shared/types';
import { cn } from '@/lib/utils';

const PRIORITY_CLASSES: Record<Priority, string> = {
  low: 'border-transparent bg-secondary text-secondary-foreground',
  medium: 'border-transparent bg-warning text-warning-foreground',
  high: 'border-destructive/30 bg-destructive/10 text-destructive',
};

const PRIORITY_LABELS: Record<Priority, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
};

interface PriorityBadgeProps {
  priority: Priority;
  className?: string;
}

export function PriorityBadge({ priority, className }: PriorityBadgeProps) {
  return (
    <Badge
      variant="outline"
      className={cn('font-medium', PRIORITY_CLASSES[priority], className)}
      data-priority={priority}
    >
      {PRIORITY_LABELS[priority]}
    </Badge>
  );
}
