import { Body, Controller, Get, HttpCode, HttpStatus, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCreatedResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiErrorResponse } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { toUserDto, UserDto } from '../users/dto/user.dto';
import { AuthService } from './auth.service';
import { CurrentUser } from './current-user.decorator';
import { AuthResponseDto } from './dto/auth-response.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { Public } from './public.decorator';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post('register')
  @ApiOperation({ summary: 'Creates an account and returns an access token' })
  @ApiCreatedResponse({ type: AuthResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'nameRequired', 'invalidEmail', 'weakPassword', 'validation')
  @ApiErrorResponse(HttpStatus.CONFLICT, 'emailTaken')
  register(@Body() dto: RegisterDto): Promise<AuthResponseDto> {
    return this.auth.register(dto);
  }

  @Public()
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Signs in (and reactivates a deactivated account)' })
  @ApiOkResponse({ type: AuthResponseDto })
  @ApiErrorResponse(HttpStatus.BAD_REQUEST, 'validation')
  @ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'invalidCredentials')
  login(@Body() dto: LoginDto): Promise<AuthResponseDto> {
    return this.auth.login(dto);
  }

  @Get('me')
  @ApiBearerAuth()
  @ApiOperation({ summary: 'The signed-in user' })
  @ApiOkResponse({ type: UserDto })
  @ApiErrorResponse(HttpStatus.UNAUTHORIZED, 'notSignedIn')
  me(@CurrentUser() user: User): UserDto {
    return toUserDto(user);
  }
}
