export interface ApkBuildStep {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
  startedAt: string | null;
  completedAt: string | null;
}

export interface ApkBuildJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  startedAt: string | null;
  completedAt: string | null;
  steps: ApkBuildStep[];
}

export interface ApkWorkflowRun {
  id: number;
  runNumber: number;
  name: string;
  displayTitle: string;
  status: string;
  conclusion: string | null;
  event: string;
  headBranch: string;
  headSha: string;
  createdAt: string;
  updatedAt: string;
  htmlUrl: string;
}

export interface ApkArtifactInfo {
  id: number;
  name: string;
  sizeInBytes: number;
  expired: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface ApkBuildMetadata {
  packageId: string;
  versionName: string;
  versionCode: number;
  fileName: string;
  sha256: string;
  builtAtUtc: string;
  signed: boolean;
}

export interface ApkBuilderStatusResponse {
  configured: boolean;
  missing: string[];
  workflowFound: boolean;
  error?: string;
  repository: string | null;
  branch: string;
  workflowFile: string;
  packageId: string;
  runs: ApkWorkflowRun[];
  latestRun: ApkWorkflowRun | null;
  jobs: ApkBuildJob[];
  latestArtifact: ApkArtifactInfo | null;
  metadata: ApkBuildMetadata | null;
}
