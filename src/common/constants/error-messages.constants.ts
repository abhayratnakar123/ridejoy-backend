export const ErrorMessages = {
  // Auth errors
  AUTH_INVALID_CREDENTIALS: 'Invalid email or password',
  AUTH_INVALID_TOKEN: 'Invalid or expired token',
  AUTH_TOKEN_EXPIRED: 'Token has expired',
  AUTH_TOKEN_REUSE_DETECTED: 'Token reuse detected',
  AUTH_USER_NOT_FOUND: 'User not found',
  AUTH_EMAIL_ALREADY_EXISTS: 'Email already registered',
  AUTH_PHONE_ALREADY_EXISTS: 'Phone number already registered',
  AUTH_WEAK_PASSWORD: 'Password does not meet requirements',
  AUTH_INVALID_OTP: 'Invalid OTP code',
  AUTH_OTP_EXPIRED: 'OTP code expired',
  AUTH_OTP_TOO_MANY_ATTEMPTS: 'Too many attempts. Please request a new OTP',
  AUTH_EMAIL_NOT_VERIFIED: 'Email not verified',
  AUTH_PHONE_NOT_VERIFIED: 'Phone not verified',
  AUTH_ACCOUNT_SUSPENDED: 'Account is suspended',
  AUTH_ACCOUNT_DELETED: 'Your account has been deleted. You can recover it using the account recovery option.',
  AUTH_NOT_VERIFIED: 'Please verify your email or phone before proceeding',

  // Host profile errors
  HOST_PROFILE_NOT_FOUND: 'Host profile not found',
  HOST_PROFILE_ALREADY_SUBMITTED: 'Host profile already submitted',
  HOST_PROFILE_NOT_SUBMITTED: 'Please submit your host profile first',
  HOST_PROFILE_AGE_RESTRICTION:
    'You must be at least 18 years old to become a host',
  HOST_PROFILE_BACKGROUND_CHECK_CONSENT_REQUIRED:
    'Background check consent required',
  HOST_PROFILE_ID_DOCS_ALREADY_UPLOADED: 'ID documents already uploaded',
  HOST_PROFILE_ID_DOCS_NOT_UPLOADED: 'ID documents not uploaded',
  HOST_PROFILE_INVALID_FILE_TYPE:
    'Invalid file type. Only JPEG and PNG are allowed',
  HOST_PROFILE_FILE_TOO_LARGE: 'File size exceeds 5MB limit',
  HOST_PROFILE_CHECKR_ALREADY_ACTIVE: 'Background check already in progress',
  HOST_PROFILE_CHECKR_NOT_STARTED: 'No background check to retry',

  // Listings — cancellation policy review
  CANCELLATION_POLICY_PENDING_REVIEW:
    'Your custom cancellation policy for this listing is still under review',

  // Validation errors
  VALIDATION_FAILED: 'Validation failed',
  INVALID_EMAIL: 'Please provide a valid email address',
  INVALID_PHONE: 'Please provide a valid phone number',
  REQUIRED_FIELD: 'This field is required',
  INVALID_STATE: 'Invalid state code',
  INVALID_ZIPCODE: 'Invalid zip code format',

  // General errors
  INTERNAL_SERVER_ERROR: 'Internal server error',
  BAD_REQUEST: 'Bad request',
  UNAUTHORIZED: 'Unauthorized',
  FORBIDDEN: 'Forbidden',
  NOT_FOUND: 'Resource not found',
  CONFLICT: 'Resource already exists',
  TOO_MANY_REQUESTS: 'Too many requests',
  UNPROCESSABLE_ENTITY: 'Unprocessable entity',
} as const;

export const ErrorCodes = {
  // Auth error codes
  AUTH_INVALID_CREDENTIALS: 'INVALID_CREDENTIALS',
  AUTH_INVALID_TOKEN: 'INVALID_TOKEN',
  AUTH_TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  AUTH_TOKEN_REUSE_DETECTED: 'TOKEN_REUSE_DETECTED',
  AUTH_USER_NOT_FOUND: 'USER_NOT_FOUND',
  AUTH_EMAIL_ALREADY_EXISTS: 'EMAIL_ALREADY_EXISTS',
  AUTH_PHONE_ALREADY_EXISTS: 'PHONE_ALREADY_EXISTS',
  AUTH_WEAK_PASSWORD: 'WEAK_PASSWORD',
  AUTH_INVALID_OTP: 'INVALID_OTP',
  AUTH_OTP_EXPIRED: 'OTP_EXPIRED',
  AUTH_OTP_TOO_MANY_ATTEMPTS: 'OTP_TOO_MANY_ATTEMPTS',
  AUTH_EMAIL_NOT_VERIFIED: 'EMAIL_NOT_VERIFIED',
  AUTH_PHONE_NOT_VERIFIED: 'PHONE_NOT_VERIFIED',
  AUTH_ACCOUNT_SUSPENDED: 'ACCOUNT_SUSPENDED',
  AUTH_ACCOUNT_DELETED: 'ACCOUNT_DELETED',
  AUTH_NOT_VERIFIED: 'NOT_VERIFIED',

  // Host profile error codes
  HOST_PROFILE_NOT_FOUND: 'HOST_PROFILE_NOT_FOUND',
  HOST_PROFILE_ALREADY_SUBMITTED: 'HOST_PROFILE_ALREADY_SUBMITTED',
  HOST_PROFILE_NOT_SUBMITTED: 'HOST_PROFILE_NOT_SUBMITTED',
  HOST_PROFILE_AGE_RESTRICTION: 'AGE_RESTRICTION',
  HOST_PROFILE_BACKGROUND_CHECK_CONSENT_REQUIRED:
    'BACKGROUND_CHECK_CONSENT_REQUIRED',
  HOST_PROFILE_ID_DOCS_ALREADY_UPLOADED: 'ID_DOCS_ALREADY_UPLOADED',
  HOST_PROFILE_ID_DOCS_NOT_UPLOADED: 'ID_DOCS_NOT_UPLOADED',
  HOST_PROFILE_INVALID_FILE_TYPE: 'INVALID_FILE_TYPE',
  HOST_PROFILE_FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  HOST_PROFILE_CHECKR_ALREADY_ACTIVE: 'CHECKR_ALREADY_ACTIVE',
  HOST_PROFILE_CHECKR_NOT_STARTED: 'CHECKR_NOT_STARTED',

  // Listings — cancellation policy review
  CANCELLATION_POLICY_PENDING_REVIEW: 'CANCELLATION_POLICY_PENDING_REVIEW',

  // Validation error codes
  VALIDATION_FAILED: 'VALIDATION_FAILED',
  INVALID_EMAIL: 'INVALID_EMAIL',
  INVALID_PHONE: 'INVALID_PHONE',
  REQUIRED_FIELD: 'REQUIRED_FIELD',
  INVALID_STATE: 'INVALID_STATE',
  INVALID_ZIPCODE: 'INVALID_ZIPCODE',

  // General error codes
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  BAD_REQUEST: 'BAD_REQUEST',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  TOO_MANY_REQUESTS: 'TOO_MANY_REQUESTS',
  UNPROCESSABLE_ENTITY: 'UNPROCESSABLE_ENTITY',
} as const;
