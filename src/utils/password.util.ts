import * as bcrypt from 'bcrypt';
import { ConfigService } from '@nestjs/config';

// Top 100 common passwords blacklist
const COMMON_PASSWORDS = new Set([
  'password',
  '123456',
  '12345678',
  'qwerty',
  'abc123',
  'monkey',
  '1234567',
  'letmein',
  'trustno1',
  'dragon',
  'baseball',
  '111111',
  'iloveyou',
  'master',
  'sunshine',
  'ashley',
  'bailey',
  'passw0rd',
  'shadow',
  '123123',
  '654321',
  'superman',
  'qazwsx',
  'michael',
  'football',
  '1234567890',
  'jennifer',
  'password1',
  '12345',
  'admin',
  'welcome',
  'login',
  'starwars',
  'hello',
  'charlie',
  'donald',
  'loveme',
  'batman',
  'qwerty123',
  'password123',
  'qwertyuiop',
  'solo',
  '654321',
  'princess',
  'adobe123',
  'photoshop',
  '123qwe',
  'azerty',
  'password1234',
  '1234',
  'admin123',
  'root',
  'test',
  'guest',
  'pass',
  'p@ssw0rd',
  'p@ssword',
  '123abc',
  'abc12345',
  '1111',
  '123321',
  '12321',
  '123456a',
  '1234qwer',
  '1q2w3e4r',
  '1qaz2wsx',
  'qwerty1',
  '123456789',
  'password!',
  '123456!',
  'admin!',
  'qwerty!',
  '123!@#',
  'password@123',
  'admin@123',
  'root123',
  'test123',
  'guest123',
]);

export class PasswordUtil {
  static async hashPassword(
    password: string,
    saltRounds: number = 12,
  ): Promise<string> {
    return bcrypt.hash(password, saltRounds);
  }

  static async comparePassword(
    password: string,
    hash: string,
  ): Promise<boolean> {
    return bcrypt.compare(password, hash);
  }

  static validatePasswordStrength(password: string): {
    valid: boolean;
    error?: string;
  } {
    // Check minimum length
    if (password.length < 6) {
      return {
        valid: false,
        error: 'Password must be at least 6 characters long',
      };
    }

    // Check for at least one letter
    if (!/[a-zA-Z]/.test(password)) {
      return {
        valid: false,
        error: 'Password must contain at least one letter',
      };
    }

    // Check for at least one number
    if (!/\d/.test(password)) {
      return {
        valid: false,
        error: 'Password must contain at least one number',
      };
    }

    // Check against common passwords
    if (COMMON_PASSWORDS.has(password.toLowerCase())) {
      return {
        valid: false,
        error: 'Password is too common. Please choose a stronger password',
      };
    }

    return { valid: true };
  }
}
