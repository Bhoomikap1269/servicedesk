export type Role = 'requester' | 'agent' | 'admin';
export type Status = 'open' | 'in_progress' | 'resolved' | 'closed';
export type Priority = 'low' | 'medium' | 'high';

export interface User {
  id: number;
  email: string;
  name: string;
  role: Role;
}

export interface Ticket {
  id: number;
  title: string;
  description: string;
  priority: Priority;
  status: Status;
  requester_id: number;
  requester_name: string;
  assignee_id: number | null;
  assignee_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface TicketEvent {
  id: number;
  action: 'created' | 'status_changed' | 'assigned' | 'commented';
  actor_name: string;
  from_status: Status | null;
  to_status: Status | null;
  note: string | null;
  created_at: string;
}

export const STATUS_LABEL: Record<Status, string> = {
  open: 'Open',
  in_progress: 'In progress',
  resolved: 'Resolved',
  closed: 'Closed',
};
