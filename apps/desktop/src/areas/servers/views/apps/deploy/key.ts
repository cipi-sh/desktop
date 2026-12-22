/** `GET /apps/:app/deploy-key`, and what a new one answers on top. */
export interface DeployKey {
  public_key?: string;
  type?: string;
  fingerprint?: string;
  repository?: string;
  branch?: string;
  public_repository?: boolean;
  needed?: boolean;
  provider?: string | null;
  provider_label?: string | null;
  token?: boolean;
  registered?: boolean;
  title?: string;
  where?: string[];
  previous_fingerprint?: string | null;
  previous_removed?: boolean;
  repository_access?: string;
  repository_error?: string | null;
}
