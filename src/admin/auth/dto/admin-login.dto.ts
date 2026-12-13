import { IsEmail, IsString, MinLength } from 'class-validator';
import { NormalizeEmail } from '../../../common/decorators/normalize-email.decorator';

export class AdminLoginDto {
  @NormalizeEmail()
  @IsEmail()
  email!: string;
  @IsString() @MinLength(8) password!: string;
}
