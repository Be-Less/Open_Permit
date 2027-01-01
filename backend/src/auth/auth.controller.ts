import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { Paginated } from '../common/pagination/paginated';
import { ApiPaginatedResponse } from '../common/swagger/api-paginated-response.decorator';
import { UserDetailDto } from '../users/dto/user.dto';
import { UsersService } from '../users/users.service';
import type { AuthUser } from './auth-user';
import { AuthService } from './auth.service';
import { CurrentUser } from './decorators/current-user.decorator';
import { Public } from './decorators/public.decorator';
import {
  LoginResponseDto,
  RegisterResponseDto,
  RegistrationOrganizationDto,
} from './dto/auth-responses.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { RegistrationOrganizationsQueryDto } from './dto/registration-organizations-query.dto';

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
  ) {}

  @Public()
  @Get('organizations')
  @ApiPaginatedResponse(RegistrationOrganizationDto)
  registrationOrganizations(
    @Query() query: RegistrationOrganizationsQueryDto,
  ): Promise<Paginated<RegistrationOrganizationDto>> {
    return this.authService.registrationOrganizations(query);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('register')
  @ApiCreatedResponse({ type: RegisterResponseDto })
  @ApiBadRequestResponse({
    description: 'Invalid input or organization not open for registration',
  })
  @ApiConflictResponse({ description: 'Email already registered' })
  @ApiTooManyRequestsResponse()
  register(@Body() dto: RegisterDto): Promise<RegisterResponseDto> {
    return this.authService.register(dto);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ type: LoginResponseDto })
  @ApiUnauthorizedResponse({ description: 'Invalid email or password' })
  @ApiForbiddenResponse({
    description: 'Account pending approval or suspended',
  })
  @ApiTooManyRequestsResponse()
  login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    return this.authService.login(dto);
  }

  @Get('profile')
  @ApiBearerAuth()
  @ApiOkResponse({ type: UserDetailDto })
  @ApiUnauthorizedResponse({ description: 'Not authenticated' })
  profile(@CurrentUser() user: AuthUser): Promise<UserDetailDto> {
    return this.usersService.findOne(user, user.id);
  }
}
