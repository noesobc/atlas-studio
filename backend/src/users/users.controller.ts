import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Patch, Post, Put } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { CurrentUser } from '../auth/current-user.decorator';
import { ApiErrorDto } from '../common/api-error';
import type { User } from '../generated/prisma/client';
import { ChangePasswordDto, PasswordConfirmationDto, UpdateProfileDto } from './dto/account.dto';
import { PreferencesDto } from './dto/preferences.dto';
import { toUserDto, UserDto } from './dto/user.dto';
import { UsersService } from './users.service';

const WRONG_PASSWORD = { type: ApiErrorDto, description: '`wrongPassword`.' };

@ApiTags('users')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ type: ApiErrorDto, description: '`notSignedIn`: missing, invalid or expired token.' })
@Controller('users/me')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @Get()
  @ApiOperation({ summary: 'Your profile' })
  @ApiOkResponse({ type: UserDto })
  profile(@CurrentUser() user: User): UserDto {
    return toUserDto(user);
  }

  @Patch()
  @ApiOperation({ summary: 'Edits your name, email or photo (only the fields sent)' })
  @ApiOkResponse({ type: UserDto })
  @ApiBadRequestResponse({ type: ApiErrorDto, description: '`nameRequired`, `invalidEmail` or `validation`.' })
  @ApiConflictResponse({ type: ApiErrorDto, description: '`emailTaken`.' })
  updateProfile(@CurrentUser() user: User, @Body() dto: UpdateProfileDto): Promise<UserDto> {
    return this.users.updateProfile(user, dto);
  }

  @Put('password')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Changes your password (asks for the current one)' })
  @ApiNoContentResponse()
  @ApiBadRequestResponse({ type: ApiErrorDto, description: '`weakPassword` or `validation`.' })
  @ApiForbiddenResponse(WRONG_PASSWORD)
  changePassword(@CurrentUser() user: User, @Body() dto: ChangePasswordDto): Promise<void> {
    return this.users.changePassword(user, dto);
  }

  @Post('deactivate')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deactivates your account until you sign in again (asks for the password)' })
  @ApiNoContentResponse({ description: 'Deactivated; the token stops working.' })
  @ApiForbiddenResponse(WRONG_PASSWORD)
  deactivate(@CurrentUser() user: User, @Body() dto: PasswordConfirmationDto): Promise<void> {
    return this.users.deactivate(user, dto.password);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Deletes your account and all your trips (asks for the password)' })
  @ApiNoContentResponse({ description: 'Deleted, with your preferences and trips.' })
  @ApiForbiddenResponse(WRONG_PASSWORD)
  delete(@CurrentUser() user: User, @Body() dto: PasswordConfirmationDto): Promise<void> {
    return this.users.delete(user, dto.password);
  }

  @Get('preferences')
  @ApiOperation({ summary: 'Your preferences (defaults until you save them)' })
  @ApiOkResponse({ type: PreferencesDto })
  preferences(@CurrentUser() user: User): Promise<PreferencesDto> {
    return this.users.preferences(user);
  }

  @Put('preferences')
  @ApiOperation({ summary: 'Saves your preferences' })
  @ApiOkResponse({ type: PreferencesDto })
  @ApiBadRequestResponse({ type: ApiErrorDto, description: '`validation`.' })
  @ApiNotFoundResponse({ type: ApiErrorDto, description: '`tripNotFound`: currentTripId is not one of your trips.' })
  savePreferences(@CurrentUser() user: User, @Body() dto: PreferencesDto): Promise<PreferencesDto> {
    return this.users.savePreferences(user, dto);
  }
}
