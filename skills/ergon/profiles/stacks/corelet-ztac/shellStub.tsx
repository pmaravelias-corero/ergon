import type { ReactNode } from 'react'
export const PageHeader = ({ title }: { title: string }) => <h1 data-testid="page-header">{title}</h1>
export const LoadingState = () => <div data-testid="loading-state" />
export const EmptyState = ({ message }: { message: string }) => <p data-testid="empty-state">{message}</p>
export const Panel = ({ children }: { children?: ReactNode }) => <div>{children}</div>
export const PanelGrid = ({ children }: { children?: ReactNode }) => <div>{children}</div>
export const StatusTag = () => null
