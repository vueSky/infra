import { IsEmail, IsIn, IsOptional } from 'class-validator';

export class InviteMemberDto {
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsIn(['member', 'owner'])
  role?: 'member' | 'owner' = 'member';
}
