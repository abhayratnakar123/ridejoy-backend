import {
  Injectable,
  NotFoundException,
  BadRequestException,
  Logger,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Form } from './entities/form.entity';
import { FormStep } from './entities/form-step.entity';
import { FormField } from './entities/form-field.entity';
import { FormSubmission } from './entities/form-submission.entity';
import { BusinessProfile } from '../business-profile/entities/business-profile.entity';
import { TravelerProfile } from '../traveler-profile/entities/traveler-profile.entity';
import { CreateFormDto } from './dto/create-form.dto';
import { SaveSubmissionDto } from './dto/save-submission.dto';
import { UpdateFormDto } from './dto/update-form.dto';
import { UpdateFormFieldDto } from './dto/update-field.dto';
import { ReorderStepsDto } from './dto/reorder-steps.dto';

@Injectable()
export class FormsService {
  private readonly logger = new Logger(FormsService.name);

  constructor(
    @InjectRepository(Form)
    private readonly formRepo: Repository<Form>,
    @InjectRepository(FormStep)
    private readonly stepRepo: Repository<FormStep>,
    @InjectRepository(FormField)
    private readonly fieldRepo: Repository<FormField>,
    @InjectRepository(FormSubmission)
    private readonly submissionRepo: Repository<FormSubmission>,
    @InjectRepository(BusinessProfile)
    private readonly businessProfileRepo: Repository<BusinessProfile>,
    @InjectRepository(TravelerProfile)
    private readonly travelerProfileRepo: Repository<TravelerProfile>,
  ) {}

  // ==================== PUBLIC API METHODS ====================

  async getLiveForm(profileType: string) {
    const forms = await this.formRepo.find({
      where: {
        profileType: profileType as any,
        status: 'published',
      },
      relations: ['steps', 'steps.fields'],
      order: { version: 'DESC' },
    });

    if (!forms.length) {
      throw new NotFoundException(
        'No published form found for this profile type',
      );
    }

    const form = forms[0];
    // Sort steps and fields by order
    form.steps.sort((a, b) => a.stepOrder - b.stepOrder);
    for (const step of form.steps) {
      step.fields.sort((a, b) => a.fieldOrder - b.fieldOrder);
    }

    return form;
  }

  async saveDraftSubmission(userId: string, dto: SaveSubmissionDto) {
    const form = await this.formRepo.findOne({ where: { id: dto.formId } });

    if (!form) {
      throw new NotFoundException('Form not found');
    }

    // Try to find existing submission
    let submission = await this.submissionRepo.findOne({
      where: { userId, formId: dto.formId },
    });

    if (submission) {
      // Update existing — merge into previous answers so earlier steps are preserved
      submission.answers = { ...(submission.answers as Record<string, any>), ...dto.answers };
      submission.currentStep = dto.currentStep || 1;
      submission.status = 'draft';
      if (dto.businessId !== undefined) {
        submission.businessId = dto.businessId ?? null;
      }
      await this.submissionRepo.save(submission);
    } else {
      // Create new
      submission = this.submissionRepo.create({
        userId,
        formId: dto.formId,
        answers: dto.answers,
        currentStep: dto.currentStep || 1,
        status: 'draft',
        businessId: dto.businessId ?? null,
      });
      await this.submissionRepo.save(submission);
    }

    return submission;
  }

  async getMySubmission(userId: string, profileType: string) {
    const forms = await this.formRepo.find({
      where: {
        profileType: profileType as any,
        status: 'published',
      },
      order: { version: 'DESC' },
    });

    if (!forms.length) {
      throw new NotFoundException(
        'No published form found for this profile type',
      );
    }

    const form = forms[0];

    const submission = await this.submissionRepo.findOne({
      where: { userId, formId: form.id },
    });

    return {
      form,
      submission: submission || null,
    };
  }

  async getFormWithProgress(userId: string, profileType: string) {
    const forms = await this.formRepo.find({
      where: {
        profileType: profileType as any,
        status: 'published',
      },
      relations: ['steps', 'steps.fields'],
      order: { version: 'DESC' },
    });
 
    if (!forms.length) {
      throw new NotFoundException(
        'No published form found for this profile type',
      );
    }
 
    const form = forms[0];
 
    // Sort steps by order
    form.steps.sort((a, b) => a.stepOrder - b.stepOrder);
    for (const step of form.steps) {
      step.fields.sort((a, b) => a.fieldOrder - b.fieldOrder);
    }
 
    const submission = await this.submissionRepo.findOne({
      where: { userId, formId: form.id },
    });
 
    const currentStep = submission?.currentStep || 1;
    const answers = submission?.answers || {};
 
    // Separate steps into old (completed) and current (currentStep onwards)
    const oldSteps = form.steps.filter((step) => step.stepOrder < currentStep);
    const currentSteps = form.steps.filter((step) => step.stepOrder >= currentStep);
 
    return {
      formId: form.id,
      formKey: form.formKey,
      title: form.title,
      description: form.description,
      currentStep,
      status: submission?.status || 'draft',
      oldSteps,
      currentSteps,
      answers,
    };
  }

  async completeSubmission(userId: string, formId: string) {
    const submission = await this.submissionRepo.findOne({
      where: { userId, formId },
      relations: ['form'],
    });

    if (!submission) {
      throw new NotFoundException('Submission not found');
    }

    // Validate required fields
    const form = await this.formRepo.findOne({
      where: { id: formId },
      relations: ['steps', 'steps.fields'],
    });

    if (!form) {
      throw new NotFoundException('Form not found');
    }

    const answers = submission.answers as any;
    const requiredFields = form.steps.flatMap((step) =>
      step.fields
        .filter((field) => field.required && this.isFieldVisible(field, answers))
        .map((field) => field.fieldKey),
    );

    const missingFields = requiredFields.filter((fieldKey) => {
      const value = answers[fieldKey];
      return value === undefined || value === null || value === '';
    });

    if (missingFields.length > 0) {
      throw new BadRequestException(
        `Missing required fields: ${missingFields.join(', ')}`,
      );
    }

    // Update submission status
    submission.status = 'completed';
    const updatedSubmission = await this.submissionRepo.save(submission);

    // Map answers to the appropriate profile entity
    if (form.profileType === 'business') {
      await this.mapToBusinessProfile(userId, answers);
    } else if (form.profileType === 'traveler') {
      await this.mapToTravelerProfile(userId, answers);
    }

    return updatedSubmission;
  }

  async validateFormAnswers(formId: string, answers: Record<string, any>) {
    const form = await this.formRepo.findOne({
      where: { id: formId },
      relations: ['steps', 'steps.fields'],
    });
    if (!form) throw new NotFoundException('Form not found');

    form.steps.sort((a, b) => a.stepOrder - b.stepOrder);
    for (const step of form.steps) step.fields.sort((a, b) => a.fieldOrder - b.fieldOrder);

    const missingFields: string[] = [];
    for (const step of form.steps) {
      for (const field of step.fields) {
        if (!field.required) continue;
        if (!this.isFieldVisible(field, answers)) continue;
        const value = answers[field.fieldKey];
        if (value === undefined || value === null || value === '') {
          missingFields.push(field.label);
        }
      }
    }

    return { valid: missingFields.length === 0, missingFields };
  }

  async addOptionToField(fieldId: string, dto: { value: string; label: string }) {
    const field = await this.fieldRepo.findOne({ where: { id: fieldId } });
    if (!field) throw new NotFoundException('Field not found');

    const options: Array<{ value: string; label: string; helpText?: string }> = Array.isArray(
      field.options,
    )
      ? [...(field.options as any[])]
      : [];

    if (options.some((o) => o.value === dto.value)) {
      throw new BadRequestException(`Option "${dto.value}" already exists on this field`);
    }

    // Insert before "other" so it stays at the end
    const otherIdx = options.findIndex((o) => o.value === 'other');
    const newOption = { value: dto.value, label: dto.label, helpText: '' };
    if (otherIdx >= 0) {
      options.splice(otherIdx, 0, newOption);
    } else {
      options.push(newOption);
    }

    field.options = options as any;
    return this.fieldRepo.save(field);
  }

  private isFieldVisible(field: FormField, answers: Record<string, any>): boolean {
    const visibleIf = field.visibleIf as any;
    if (!visibleIf) return true;
    const { field: depField, value: expected } = visibleIf;
    const current = answers[depField];
    if (Array.isArray(current)) return current.includes(expected);
    if (typeof current === 'object' && current !== null) {
      return (current as Record<string, boolean>)[expected] === true;
    }
    if (typeof current === 'boolean') return current === (expected === 'true');
    return current === expected;
  }

  private async mapToBusinessProfile(userId: string, answers: any) {
    const mapping: Record<string, string> = {
      business_name: 'businessName',
      business_street1: 'businessStreet1',
      business_street2: 'businessStreet2',
      business_city: 'businessCity',
      business_state: 'businessState',
      business_zipcode: 'businessZipcode',
      primary_contact_first_name: 'primaryContactFirstName',
      primary_contact_last_name: 'primaryContactLastName',
      primary_contact_phone: 'primaryContactPhone',
      primary_contact_email: 'primaryContactEmail',
      max_guests: 'maxGuests',
      max_horses: 'maxHorses',
      max_trailer_size: 'maxTrailerSize',
      has_own_insurance: 'hasOwnInsurance',
      insurance_document: 'insuranceDocumentKey',
      property_video: 'propertyVideoKey',
      // Legacy individual toggles (kept for backwards compatibility)
      offers_overnight_boarding: 'offersOvernightBoarding',
      offers_human_lodging: 'offersHumanLodging',
      offers_haul_in_spot: 'offersHaulInSpot',
      offers_layover: 'offersLayover',
      offers_guided_overnight: 'offersGuidedOvernight',
      offers_guided_day_only: 'offersGuidedDayOnly',
      rv_hookups: 'rvHookups',
      dry_rv_parking: 'dryRvParking',
      boondocking: 'boondocking',
      no_human_lodging: 'noHumanLodging',
      other_accommodations: 'otherAccommodations',
      feed_and_watering: 'feedAndWatering',
      additional_bedding: 'additionalBedding',
      shared_use_spaces: 'sharedUseSpaces',
      security_systems: 'securitySystems',
      riding_areas: 'ridingAreas',
      riding_opportunities: 'ridingOpportunities',
    };

    // toggle_group fields: fieldKey → { optionValue → columnName }
    // Each selected option becomes true; every other option in the group becomes false.
    const toggleGroupMapping: Record<string, Record<string, string>> = {
      services_offered: {
        overnight_boarding: 'offersOvernightBoarding',
        human_lodging: 'offersHumanLodging',
        haul_in_spot: 'offersHaulInSpot',
        layover: 'offersLayover',
        guided_overnight: 'offersGuidedOvernight',
        guided_day_only: 'offersGuidedDayOnly',
      },
      accommodations: {
        rv_hookups: 'rvHookups',
        dry_rv_parking: 'dryRvParking',
        boondocking: 'boondocking',
        no_human_lodging: 'noHumanLodging',
        other_accommodations: 'otherAccommodations',
      },
      amenities: {
        feed_and_watering: 'feedAndWatering',
        additional_bedding: 'additionalBedding',
        shared_use_spaces: 'sharedUseSpaces',
        security_systems: 'securitySystems',
        riding_areas: 'ridingAreas',
        riding_opportunities: 'ridingOpportunities',
      },
    };

    const businessProfileData: any = {};
    for (const [sourceKey, targetKey] of Object.entries(mapping)) {
      if (answers[sourceKey] !== undefined) {
        businessProfileData[targetKey] = answers[sourceKey];
      }
    }

    // Insurance: the form sends `own_liability_insurance` as an object
    // ({ company, type, docUri }) — extract the document URL into
    // insuranceDocumentKey so the admin verification queue can pick it up.
    // Also tolerate a plain string (legacy) and the older `insurance_document` key.
    const insuranceAnswer =
      answers.own_liability_insurance ?? answers.insurance_document;
    if (insuranceAnswer !== undefined && insuranceAnswer !== null) {
      const docUrl =
        typeof insuranceAnswer === 'string'
          ? insuranceAnswer
          : (insuranceAnswer.docUri ?? insuranceAnswer.url ?? null);
      if (docUrl) {
        businessProfileData.insuranceDocumentKey = docUrl;
        // Host provided an insurance document → they have their own insurance.
        if (businessProfileData.hasOwnInsurance === undefined) {
          businessProfileData.hasOwnInsurance = true;
        }
      }
      // Capture provider details when the answer is the structured object.
      // `type` is the form's policy field, `company` is the insurer name.
      if (typeof insuranceAnswer === 'object') {
        if (insuranceAnswer.company)
          businessProfileData.insuranceCompany = insuranceAnswer.company;
        if (insuranceAnswer.type)
          businessProfileData.insurancePolicyNumber = insuranceAnswer.type;
      }
    }

    // Expand toggle_group objects { optionValue: boolean } into individual boolean columns
    for (const [groupKey, optionMapping] of Object.entries(toggleGroupMapping)) {
      const groupValue = answers[groupKey];
      if (groupValue === null || groupValue === undefined) continue;
      if (typeof groupValue !== 'object' || Array.isArray(groupValue)) continue;
      const groupObj = groupValue as Record<string, boolean>;
      for (const [optionValue, columnKey] of Object.entries(optionMapping)) {
        if (optionValue in groupObj) {
          businessProfileData[columnKey] = Boolean(groupObj[optionValue]);
        }
      }
    }

    if (Object.keys(businessProfileData).length > 0) {
      businessProfileData.profileSubmittedAt = new Date();

      const existing = await this.businessProfileRepo.findOne({
        where: { userId },
      });
      if (existing) {
        Object.assign(existing, businessProfileData);
        await this.businessProfileRepo.save(existing);
      } else {
        const created = this.businessProfileRepo.create({
          userId,
          ...businessProfileData,
        });
        await this.businessProfileRepo.save(created);
      }

      this.logger.log(
        `Mapped form answers to BusinessProfile for user: ${userId}`,
      );
    }
  }

  private async mapToTravelerProfile(userId: string, answers: any) {
    const profileData: Partial<TravelerProfile> = {};

    // Scalar fields (supporting both standard patterns and actual DB form keys)
    const scalarMapping: Record<string, keyof TravelerProfile> = {
      gender: 'gender',
      pronoun_preference: 'pronounPreference',
      community_preference: 'communityPreference',
      communities_environments: 'communityPreference', // Database form key
      usage_pattern: 'usagePattern',
      plan_use_ridejoy: 'usagePattern', // Database form key
      travels_with_horses: 'travelsWithHorses',
      travel_with_horses: 'travelsWithHorses', // Database form key
      trailer_size: 'trailerSize',
      tell_us_about_your_set_up: 'trailerSize', // Database form key
      truck_trailer_length: 'truckTrailerLength',
      combined_truck_and_trailer_length: 'truckTrailerLength', // Database form key
      is_professional_rider: 'isProfessionalRider',
    };

    for (const [fieldKey, entityKey] of Object.entries(scalarMapping)) {
      if (answers[fieldKey] !== undefined) {
        let val = answers[fieldKey];
        if (Array.isArray(val)) {
          val = val.join(', ');
        } else if (typeof val === 'object' && val !== null) {
          val = Object.keys(val).filter((k) => (val as any)[k] === true).join(', ');
        }
        (profileData as any)[entityKey] = val;
      }
    }

    // Array fields (supporting both standard patterns and actual DB form keys)
    const arrayMapping: Record<string, keyof TravelerProfile> = {
      riding_vibe: 'ridingVibe',
      types_riding_excites_you: 'ridingVibe', // Database form key
      riding_styles: 'ridingStyles',
      style_of_riding: 'ridingStyles', // Database form key
      terrain_interests: 'terrainInterests',
      interested_in_riding: 'terrainInterests', // Database form key
      unmounted_activities: 'unmountedActivities',
      unmounted_experiences: 'unmountedActivities', // Database form key
      travel_styles: 'travelStyles',
      how_do_you_travel: 'travelStyles', // Database form key
      hookup_needs: 'hookupNeeds',
      need_hookups_while_traveling: 'hookupNeeds', // Database form key
    };

    for (const [fieldKey, entityKey] of Object.entries(arrayMapping)) {
      if (answers[fieldKey] !== undefined) {
        const val = answers[fieldKey];
        (profileData as any)[entityKey] = Array.isArray(val)
          ? val
          : Object.keys(val).filter((k) => val[k] === true);
      }
    }

    // JSONB fields
    if (answers.accessibility_needs !== undefined) {
      profileData.accessibilityNeeds = answers.accessibility_needs;
    }
    if (answers.professional_credentials !== undefined) {
      profileData.professionalCredentials = answers.professional_credentials;
    }
    if (answers.horses !== undefined) {
      profileData.horses = answers.horses;
    }

    if (Object.keys(profileData).length === 0) return;

    profileData.formCompletedAt = new Date();

    const existing = await this.travelerProfileRepo.findOne({ where: { userId } });
    if (existing) {
      Object.assign(existing, profileData);
      await this.travelerProfileRepo.save(existing);
    } else {
      await this.travelerProfileRepo.save(
        this.travelerProfileRepo.create({ userId, ...profileData }),
      );
    }

    this.logger.log(`Mapped form answers to TravelerProfile for user: ${userId}`);
  }

  // ==================== ADMIN API METHODS ====================

  async createForm(dto: CreateFormDto) {
    const formEntity = this.formRepo.create({
      formKey: dto.formKey,
      profileType: dto.profileType,
      version: dto.version,
      status: dto.status || 'draft',
      title: dto.title,
      description: dto.description,
      steps: dto.steps.map((step) => ({
        title: step.title,
        description: step.description,
        stepOrder: step.stepOrder,
        progressPercent: step.progressPercent,
        fields: step.fields.map((field) => ({
          fieldKey: field.fieldKey,
          type: field.type,
          label: field.label,
          placeholder: field.placeholder,
          helpText: field.helpText,
          required: field.required,
          fieldOrder: field.fieldOrder,
          options: field.options,
          validations: field.validations,
          visibleIf: field.visibleIf,
          metadata: field.metadata,
        })),
      })),
    });

    const saved = await this.formRepo.save(formEntity);
    return this.getFormById(saved.id);
  }

  async addStep(
    formId: string,
    title: string,
    description?: string,
    stepOrder?: number,
  ) {
    const form = await this.formRepo.findOne({ where: { id: formId } });

    if (!form) {
      throw new NotFoundException('Form not found');
    }

    const lastStep = await this.stepRepo.findOne({
      where: { formId },
      order: { stepOrder: 'DESC' },
    });

    const order = stepOrder || (lastStep ? lastStep.stepOrder + 1 : 1);

    const step = this.stepRepo.create({
      formId,
      title,
      description,
      stepOrder: order,
    });
    return this.stepRepo.save(step);
  }

  async addField(stepId: string, fieldData: any) {
    const step = await this.stepRepo.findOne({ where: { id: stepId } });

    if (!step) {
      throw new NotFoundException('Step not found');
    }

    const field = this.fieldRepo.create({ stepId, ...fieldData });
    return this.fieldRepo.save(field);
  }

  async publishForm(formId: string) {
    const form = await this.formRepo.findOne({ where: { id: formId } });

    if (!form) {
      throw new NotFoundException('Form not found');
    }

    // Archive other published forms with same formKey
    await this.formRepo
      .createQueryBuilder()
      .update(Form)
      .set({ status: 'archived' })
      .where('form_key = :formKey AND status = :status AND id != :id', {
        formKey: form.formKey,
        status: 'published',
        id: formId,
      })
      .execute();

    form.status = 'published';
    return this.formRepo.save(form);
  }

  async updateForm(formId: string, dto: UpdateFormDto) {
    await this.formRepo.update(formId, dto as any);
    return this.formRepo.findOne({ where: { id: formId } });
  }

  async deleteField(fieldId: string) {
    const field = await this.fieldRepo.findOne({ where: { id: fieldId } });
    if (!field) {
      throw new NotFoundException('Field not found');
    }
    return this.fieldRepo.remove(field);
  }

  async updateStep(
    stepId: string,
    dto: { title?: string; description?: string; stepOrder?: number },
  ) {
    await this.stepRepo.update(stepId, dto as any);
    return this.stepRepo.findOne({ where: { id: stepId } });
  }

  async deleteStep(stepId: string) {
    const step = await this.stepRepo.findOne({ where: { id: stepId } });
    if (!step) {
      throw new NotFoundException('Step not found');
    }
    return this.stepRepo.remove(step);
  }

  async updateField(fieldId: string, dto: UpdateFormFieldDto) {
    await this.fieldRepo.update(fieldId, dto as any);
    return this.fieldRepo.findOne({ where: { id: fieldId } });
  }

  async reorderSteps(formId: string, dto: ReorderStepsDto) {
    for (const step of dto.steps) {
      await this.stepRepo.update(step.stepId, { stepOrder: step.newOrder });
    }
    return { success: true };
  }

  async getFormById(formId: string) {
    const form = await this.formRepo.findOne({
      where: { id: formId },
      relations: ['steps', 'steps.fields'],
    });

    if (form) {
      form.steps.sort((a, b) => a.stepOrder - b.stepOrder);
      for (const step of form.steps) {
        step.fields.sort((a, b) => a.fieldOrder - b.fieldOrder);
      }
    }

    return form;
  }

  async getAllForms() {
    const forms = await this.formRepo.find({
      relations: ['steps'],
      order: { createdAt: 'DESC' },
    });

    for (const form of forms) {
      form.steps.sort((a, b) => a.stepOrder - b.stepOrder);
    }

    return forms;
  }
}
