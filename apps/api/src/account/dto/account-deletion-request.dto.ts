import type { AccountDeletionRequest } from '@fintrack/shared';
import { IdentityProofRequestDto } from '../../auth/proof/identity-proof-request.dto.js';

/** Delete the own account (B26). The service checks password and code, like `turn-off`. */
export class AccountDeletionRequestDto
  extends IdentityProofRequestDto
  implements AccountDeletionRequest {}
