export type RegistrantType = 'individual' | 'company';

export type NDDStatus = 'Valid' | 'Under Review' | 'No documents' | 'Invalid' | 'Suspended';

export type PipelineStepStatus = 'Sent' | 'Pending' | 'Must be sent' | 'Not Sent' | 'Failed' | '—' | '1st Sent' | '2 Alerts Sent' | string;

export type ANRTComplianceStatus = 
  | 'approved'
  | 'under_review'
  | 'rejected'
  | 'pending_document'
  | 'late_submission'
  | 'suspended';

export type DocumentType = 'CIN' | 'RC' | 'ICE_PATENTE' | 'PROCURATION';

export interface NDDRecord {
  id: string;
  ndd: string;
  status: NDDStatus;
  sentAlertEmail: PipelineStepStatus;
  firstAlertSent?: boolean;
  firstAlertDate?: string;
  secondAlertSent?: boolean;
  secondAlertDate?: string;
  secondAlertEligible?: boolean;
  sentToSRS: PipelineStepStatus;
  sentToANRT: PipelineStepStatus;
  dateAdded: string;
  clientName?: string;
  clientEmail?: string;
  documentType?: DocumentType;
}

export interface Domain {
  id: string;
  name: string;
  extension: '.ma' | '.co.ma' | '.net.ma' | '.org.ma' | '.press.ma' | '.ac.ma';
  registrantName: string;
  registrantType: RegistrantType;
  registrantEmail: string;
  registrantPhone: string;
  registrationDate: string;
  expiryDate: string;
  status: NDDStatus;
  anrtStatus: ANRTComplianceStatus;
  sentAlertEmail: PipelineStepStatus;
  sentToSRS: PipelineStepStatus;
  sentToANRT: PipelineStepStatus;
  documentId?: string;
  daysToSuspension?: number;
  autoRenew: boolean;
  priceMAD: number;
}

export type FileFormat = 'pdf' | 'png' | 'jpg' | 'jpeg' | 'webp';

export interface UploadedDocumentFile {
  id: string;
  name: string;
  type: DocumentType;
  label: string;
  format: FileFormat;
  fileName: string;
  fileSize: string;
  uploadedAt: string;
  status: 'under_review' | 'approved' | 'rejected';
  rejectionReason?: string;
  documentNumber?: string;
}

export interface DocumentVerification {
  id: string;
  domainName: string;
  clientName: string;
  clientType: RegistrantType;
  documentType: DocumentType;
  documentNumber: string;
  iceNumber?: string;
  uploadedAt: string;
  deadline: string;
  status: 'under_review' | 'approved' | 'rejected' | 'late_submission';
  fileName: string;
  fileSize: string;
  documents?: UploadedDocumentFile[];
  whoisRegistrantName?: string;
  nameMatchesWHOIS?: boolean;
  rejectionReason?: string;
  reviewNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export type LateDocumentCategory = 'recently_uploaded' | 'valid_pending_transmission';
export type LateDocumentSource = 'anrt_notice' | 'pre_notice';

export interface LateDocument {
  id: string;
  domainName: string;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  category: LateDocumentCategory;
  source?: LateDocumentSource;
  anrtNoticeRef?: string;
  documentType: DocumentType;
  uploadedAt: string;
  registrationDate?: string;
  reviewStatus: 'under_review' | 'approved' | 'rejected';
  invalidReason?: string;
  transmittedAt?: string;
  deadline: string;
  daysLate?: number;
  daysRemainingBeforeSuspension: number;
  status: 'warning' | 'urgent' | 'critical' | 'pending_sync';
  sentToSRS?: PipelineStepStatus;
  sentToANRT?: PipelineStepStatus;
  lastReminderSent?: string;
  remindersCount: number;
  verificationId?: string;
}

export type TicketStatus = 'open' | 'closed' | 'in_progress' | 'waiting_client' | 'resolved';

export interface Ticket {
  id: string;
  ticketNumber: string;
  subject: string;
  category: 'ANRT_KYC' | 'DOMAIN_RENEWAL' | 'OWNERSHIP_PROOF' | 'TECHNICAL';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: TicketStatus;
  clientName: string;
  clientEmail: string;
  domainName?: string;
  createdAt: string;
  updatedAt: string;
  lastMessageSnippet: string;
  unreadCount?: number;
}

export interface DailyRegistrationPoint {
  day: number;
  thisMonth: number;
  lastMonth: number;
}

export interface DashboardStats {
  totalRegisteredThisMonth: number;
  totalRegisteredLastMonth: number;
  growthPercentage: number;
  underReviewCount: number;
  approvedCount: number;
  rejectedCount: number;
  totalClientsCount: number;
  lateDocumentsCount: number;
  openTicketsCount: number;
  dailyRegistrations: DailyRegistrationPoint[];
}

export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';
export type TaskCategory = 'verification' | 'transmission' | 'alert' | 'ticket' | 'compliance';

export interface TeamMember {
  id: string;
  name: string;
  role: string;
  email: string;
  initials: string;
  avatarColor: string;
}

export interface TaskAttachment {
  id: string;
  fileName: string;
  fileSize: string;
  fileType: 'pdf' | 'png' | 'jpg' | 'doc' | 'sheet';
  fileUrl?: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  category: TaskCategory;
  priority: TaskPriority;
  status: TaskStatus;
  dueDate: string;
  assignees: string[];
  assignedTo?: string;
  domainName?: string;
  attachments?: TaskAttachment[];
  link?: string;
  createdAt: string;
}



